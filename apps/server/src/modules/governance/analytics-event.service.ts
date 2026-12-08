import { HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ANONYMOUS_EVENT_NAMES, ErrorCode, type AnalyticsEventInput } from '@zhilv/contracts';
import { AnalyticsService } from '../../shared/analytics/analytics.module';
import { RedisService } from '../../shared/cache/redis.module';
import { DbService } from '../../shared/db/db.module';

/** 限流窗口与阈值，见 04 §3.21 规则 3 */
const RATE_WINDOW_SECONDS = 60;
const RATE_LIMIT_PER_IP = 60;
const RATE_LIMIT_PER_USER = 120;

/**
 * 埋点里不该出现的东西：身份、位置、正文。
 * 埋点只记「发生了什么」，不是第二个业务接口，也不是日志旁路。
 */
const FORBIDDEN_PROP_KEYS = new Set([
  'phone',
  'mobile',
  'phoneNumber',
  'token',
  'accessToken',
  'authorization',
  'lat',
  'lng',
  'latitude',
  'longitude',
  'coordinate',
  'text',
  'content',
  'intro',
  'originalText',
]);

const PHONE_PATTERN = /^1[3-9]\d{9}$/;

/**
 * M20 前端事件上报（04 §3.21）。
 *
 * 三条硬约束：匿名只接受浏览类事件；事件名必须落在白名单（由契约层 zod 保证）；
 * 埋点失败绝不能影响用户操作，因此写库异常由 AnalyticsService 吞掉。
 */
@Injectable()
export class AnalyticsEventService {
  private readonly logger = new Logger(AnalyticsEventService.name);

  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
    private readonly analytics: AnalyticsService,
  ) {}

  async ingest(input: AnalyticsEventInput, user: { id: number } | null, ip: string): Promise<void> {
    if (!user && !ANONYMOUS_EVENT_NAMES.includes(input.eventName)) {
      throw new UnauthorizedException({
        code: ErrorCode.Unauthorized,
        message: '登录已失效，请重新登录',
      });
    }

    await this.enforceRateLimit(user, ip);

    const tripId = await this.resolveVisibleTripId(input.tripId, user?.id ?? null);
    const props = this.sanitizeProps(input.eventName, input.props);

    await this.analytics.record({
      eventName: input.eventName,
      userId: user?.id ?? null,
      tripId,
      props,
    });
  }

  /**
   * 行程不可见时丢弃 trip_id 但不报错。
   * 返回 404 会把这个端点变成「行程存在性探测器」（BR-10），所以宁可少一个维度。
   */
  private async resolveVisibleTripId(tripId: number | undefined, userId: number | null): Promise<number | null> {
    if (!tripId || userId === null) return null;

    const { rows } = await this.db.query(
      `select 1 from trip t
        where t.id = $1
          and t.status <> 'deleted'
          and (t.owner_id = $2
               or exists (select 1 from trip_member m
                           where m.trip_id = t.id and m.user_id = $2 and m.removed_at is null))`,
      [tripId, userId],
    );
    return rows.length > 0 ? tripId : null;
  }

  /** 键名黑名单 + 手机号兜底；只记键名，不记值 */
  private sanitizeProps(
    eventName: string,
    props: Record<string, string | number | boolean> | undefined,
  ): Record<string, string | number | boolean> {
    if (!props) return {};

    const safe: Record<string, string | number | boolean> = {};
    const dropped: string[] = [];

    for (const [key, value] of Object.entries(props)) {
      if (FORBIDDEN_PROP_KEYS.has(key) || (typeof value === 'string' && PHONE_PATTERN.test(value))) {
        dropped.push(key);
        continue;
      }
      safe[key] = value;
    }

    if (dropped.length > 0) {
      this.logger.warn(`埋点 ${eventName} 丢弃敏感字段: ${dropped.join(',')}`);
    }
    return safe;
  }

  /** 单 IP 60 次/分钟；登录态另按用户 120 次/分钟（04 §3.21 规则 3） */
  private async enforceRateLimit(user: { id: number } | null, ip: string): Promise<void> {
    const buckets: Array<{ key: string; limit: number; subject: string }> = [
      { key: `zhilv:rl:events:ip:${ip}`, limit: RATE_LIMIT_PER_IP, subject: `ip=${ip}` },
    ];
    if (user) {
      buckets.push({
        key: `zhilv:rl:events:user:${user.id}`,
        limit: RATE_LIMIT_PER_USER,
        subject: `userId=${user.id}`,
      });
    }

    for (const bucket of buckets) {
      const count = await this.redis.client.incr(bucket.key);
      if (count === 1) {
        await this.redis.client.expire(bucket.key, RATE_WINDOW_SECONDS);
      }
      if (count > bucket.limit) {
        this.logger.warn(`埋点上报触发限流 ${bucket.subject} count=${count}`);
        throw new HttpException(
          { code: ErrorCode.RateLimited, message: '操作过于频繁，请稍后再试' },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }
}
