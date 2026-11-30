import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { DbService } from '../db/db.module';

/**
 * 埋点（M20）：只写关键业务事件，供看板统计漏斗与转化。
 * 写失败不影响主链路，因此统一吞掉异常并记录日志。
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(private readonly db: DbService) {}

  async record(input: {
    eventName: string;
    userId?: number | null;
    tripId?: number | null;
    props?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.db.query(
        `insert into analytics_event (event_name, user_id, trip_id, props, occurred_at)
         values ($1, $2, $3, $4::jsonb, now())`,
        [input.eventName, input.userId ?? null, input.tripId ?? null, JSON.stringify(input.props ?? {})],
      );
    } catch (error) {
      // 埋点失败不应阻断业务
      this.logger.warn(`埋点写入失败 ${input.eventName}: ${(error as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [AnalyticsService], exports: [AnalyticsService] })
export class AnalyticsModule {}
