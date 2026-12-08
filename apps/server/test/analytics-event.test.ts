import { describe, expect, it, vi } from 'vitest';
import { HttpException, UnauthorizedException } from '@nestjs/common';
import type { AnalyticsEventInput } from '@zhilv/contracts';
import { AnalyticsEventService } from '../src/modules/governance/analytics-event.service';
import type { DbService } from '../src/shared/db/db.module';
import type { RedisService } from '../src/shared/cache/redis.module';
import type { AnalyticsService } from '../src/shared/analytics/analytics.module';

/** 记录下来的埋点，用来断言清洗结果 */
interface RecordedEvent {
  eventName: string;
  userId?: number | null;
  tripId?: number | null;
  props?: Record<string, unknown>;
}

function makeService(options: {
  tripVisible?: boolean;
  incrStart?: number;
} = {}): {
  service: AnalyticsEventService;
  recorded: RecordedEvent[];
  queries: Array<{ sql: string; params: unknown[] }>;
} {
  const recorded: RecordedEvent[] = [];
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const tripVisible = options.tripVisible ?? true;

  const db = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return { rows: tripVisible ? [{ '?column?': 1 }] : [] };
    }),
  } as unknown as DbService;

  let count = options.incrStart ?? 0;
  const redis = {
    client: {
      incr: vi.fn(async () => {
        count += 1;
        return count;
      }),
      expire: vi.fn(async () => 1),
    },
  } as unknown as RedisService;

  const analytics = {
    record: vi.fn(async (input: RecordedEvent) => {
      recorded.push(input);
    }),
  } as unknown as AnalyticsService;

  return { service: new AnalyticsEventService(db, redis, analytics), recorded, queries };
}

function event(partial: Partial<AnalyticsEventInput> = {}): AnalyticsEventInput {
  return { eventName: 'map_expanded', ...partial } as AnalyticsEventInput;
}

describe('AnalyticsEventService 匿名规则', () => {
  it('匿名只能上报浏览类事件，其余 401', async () => {
    const { service } = makeService();
    await expect(service.ingest(event(), null, '1.1.1.1')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('匿名上报 page_view 成功，user_id 为空', async () => {
    const { service, recorded } = makeService();
    await service.ingest(event({ eventName: 'page_view', props: { path: '/' } }), null, '1.1.1.1');

    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.userId).toBeNull();
    expect(recorded[0]?.eventName).toBe('page_view');
  });
});

describe('AnalyticsEventService 行程归属', () => {
  it('行程不可见时只丢弃 trip_id，不报错（避免探测行程是否存在）', async () => {
    const { service, recorded } = makeService({ tripVisible: false });
    await service.ingest(event({ tripId: 2001 }), { id: 1001 }, '1.1.1.1');

    expect(recorded[0]?.tripId).toBeNull();
  });

  it('行程可见时保留 trip_id', async () => {
    const { service, recorded, queries } = makeService({ tripVisible: true });
    await service.ingest(event({ tripId: 2001 }), { id: 1001 }, '1.1.1.1');

    expect(recorded[0]?.tripId).toBe(2001);
    expect(queries[0]?.params).toEqual([2001, 1001]);
  });

  it('匿名带 tripId 时直接置空，不查库', async () => {
    const { service, recorded, queries } = makeService();
    await service.ingest(event({ eventName: 'poi_view', tripId: 2001 }), null, '1.1.1.1');

    expect(recorded[0]?.tripId).toBeNull();
    expect(queries).toHaveLength(0);
  });
});

describe('AnalyticsEventService props 清洗', () => {
  it('丢弃敏感键与手机号值，只留行为字段', async () => {
    const { service, recorded } = makeService();
    await service.ingest(
      event({
        tripId: 2001,
        props: {
          pointCount: 12,
          phone: '13800138000',
          mobile: 13800138000,
          lat: 31.23,
          text: '攻略原文',
          note: '13800138000',
          platform: 'mobile',
        },
      }),
      { id: 1001 },
      '1.1.1.1',
    );

    expect(recorded[0]?.props).toEqual({ pointCount: 12, platform: 'mobile' });
  });
});

describe('AnalyticsEventService 限流', () => {
  it('超限返回 429 + 10006', async () => {
    const { service } = makeService({ incrStart: 60 });
    const failure = await service.ingest(event(), { id: 1001 }, '1.1.1.1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(429);
    expect((failure as HttpException).getResponse()).toMatchObject({ code: 10006 });
  });
});
