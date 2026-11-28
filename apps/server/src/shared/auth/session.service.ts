import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import type { SessionUser } from '@zhilv/contracts';
import { RedisService } from '../cache/redis.module';

export interface StoredSession extends SessionUser {
  role: 'user' | 'admin';
}

/**
 * 会话存储：Redis，客户端持有 token（ADR-06，不用 JWT）。
 * 维护 user -> tokens 索引，使「停用/注销立即踢下线」成为一次集合删除。
 */
@Injectable()
export class SessionService {
  private readonly ttlSeconds: number;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.ttlSeconds = config.get<number>('AUTH_SESSION_TTL_SECONDS') ?? 2_592_000;
  }

  private static userIndexKey(userId: number): string {
    return `zhilv:usess:${userId}`;
  }

  async create(user: SessionUser): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('hex');
    const payload: StoredSession = { ...user, role: 'user' };
    await this.redis.client.set(
      RedisService.sessionKey(token),
      JSON.stringify(payload),
      'EX',
      this.ttlSeconds,
    );
    const indexKey = SessionService.userIndexKey(user.id);
    await this.redis.client.sadd(indexKey, token);
    await this.redis.client.expire(indexKey, this.ttlSeconds);
    return { token, expiresAt: new Date(Date.now() + this.ttlSeconds * 1000) };
  }

  async get(token: string): Promise<StoredSession | null> {
    const raw = await this.redis.client.get(RedisService.sessionKey(token));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredSession;
    } catch {
      return null;
    }
  }

  async destroy(token: string): Promise<void> {
    const session = await this.get(token);
    await this.redis.client.del(RedisService.sessionKey(token));
    if (session) {
      await this.redis.client.srem(SessionService.userIndexKey(session.id), token);
    }
  }

  /** 踢掉某用户的所有会话（停用、注销、改绑手机号后使用） */
  async destroyAllForUser(userId: number, exceptToken?: string): Promise<void> {
    const indexKey = SessionService.userIndexKey(userId);
    const tokens = await this.redis.client.smembers(indexKey);
    for (const token of tokens) {
      if (exceptToken && token === exceptToken) continue;
      await this.redis.client.del(RedisService.sessionKey(token));
    }
    if (exceptToken && tokens.includes(exceptToken)) {
      const others = tokens.filter((token) => token !== exceptToken);
      // SREM 至少要有一个成员参数，否则 Redis 直接报错
      if (others.length > 0) {
        await this.redis.client.srem(indexKey, ...others);
      }
      await this.redis.client.sadd(indexKey, exceptToken);
    } else {
      await this.redis.client.del(indexKey);
    }
  }

  async ttl(token: string): Promise<number> {
    return this.redis.client.ttl(RedisService.sessionKey(token));
  }

  /** 更新会话里的用户状态（注销冷静期期间守卫据此判定） */
  async updateUser(
    token: string,
    patch: Partial<Pick<SessionUser, 'status' | 'nickname' | 'phoneMasked'>>,
  ): Promise<void> {
    const session = await this.get(token);
    if (!session) return;
    const next: StoredSession = { ...session, ...patch };
    await this.redis.client.set(
      RedisService.sessionKey(token),
      JSON.stringify(next),
      'EX',
      this.ttlSeconds,
    );
  }

  /** 更新某用户所有会话里的用户信息（改昵称、换绑手机号） */
  async updateUserByUserId(
    userId: number,
    patch: Partial<Pick<SessionUser, 'status' | 'nickname' | 'phoneMasked'>>,
  ): Promise<void> {
    const tokens = await this.redis.client.smembers(SessionService.userIndexKey(userId));
    for (const token of tokens) {
      await this.updateUser(token, patch);
    }
  }

  get sessionTtlSeconds(): number {
    return this.ttlSeconds;
  }
}
