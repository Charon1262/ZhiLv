import { describe, expect, it } from 'vitest';
import { TransportService } from '../src/shared/map/transport.service';
import { haversine } from '../src/shared/map/transport.service';

/** estimateLocal 不用 Redis 也不用高德，构造时给空桩即可 */
function makeService(): TransportService {
  const redis = {} as never;
  const config = { get: () => '' } as never;
  return new TransportService(redis, config);
}

/** 以象限点构造距离：纬度 1 度约 111.19km */
function pointNorth(meters: number): { lat: number; lng: number } {
  return { lat: meters / 111_194.9, lng: 0 };
}

describe('haversine', () => {
  it('同一点距离为 0', () => {
    expect(haversine({ lat: 30.25, lng: 120.15 }, { lat: 30.25, lng: 120.15 })).toBe(0);
  });

  it('纬度差 1 度约等于 111km', () => {
    const meters = haversine({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(meters).toBeGreaterThan(110_000);
    expect(meters).toBeLessThan(112_500);
  });

  it('杭州东站到西湖约 8 公里', () => {
    // 真实坐标，用来防止公式系数被改错
    const meters = haversine({ lat: 30.2907, lng: 120.2127 }, { lat: 30.2448, lng: 120.1503 });
    expect(meters / 1000).toBeGreaterThan(6);
    expect(meters / 1000).toBeLessThan(10);
  });
});

describe('estimateLocal', () => {
  const service = makeService();
  const origin = { lat: 30.25, lng: 120.15 };

  it('缺坐标返回 null，由调用方兜底', () => {
    expect(service.estimateLocal(null, origin)).toBeNull();
    expect(service.estimateLocal(origin, null)).toBeNull();
    expect(service.estimateLocal(null, null)).toBeNull();
  });

  it('1.5 公里内按步行', () => {
    const result = service.estimateLocal(origin, {
      lat: origin.lat + pointNorth(1_000).lat,
      lng: origin.lng,
    });
    expect(result?.mode).toBe('步行');
    expect(result?.basis).toBe('coords');
  });

  it('步行至少 5 分钟，不会出现 0 分钟', () => {
    const result = service.estimateLocal(origin, {
      lat: origin.lat + pointNorth(50).lat,
      lng: origin.lng,
    });
    expect(result?.mode).toBe('步行');
    expect(result?.minutes).toBe(5);
  });

  it('1.5–12 公里按地铁', () => {
    const result = service.estimateLocal(origin, {
      lat: origin.lat + pointNorth(5_000).lat,
      lng: origin.lng,
    });
    expect(result?.mode).toBe('地铁');
    expect(result?.minutes).toBeGreaterThan(0);
  });

  it('12 公里以上按驾车', () => {
    const result = service.estimateLocal(origin, {
      lat: origin.lat + pointNorth(15_000).lat,
      lng: origin.lng,
    });
    expect(result?.mode).toBe('驾车');
  });

  it('30 公里以上仍按驾车，用城际速度', () => {
    const result = service.estimateLocal(origin, {
      lat: origin.lat + pointNorth(60_000).lat,
      lng: origin.lng,
    });
    expect(result?.mode).toBe('驾车');
    // 60km ÷ 55km/h ≈ 65 分钟 + 10 分钟固定开销
    expect(result?.minutes).toBeGreaterThan(60);
    expect(result?.minutes).toBeLessThan(80);
  });

  it('距离增加时耗时不会变短', () => {
    const distances = [500, 1_000, 3_000, 8_000, 20_000, 50_000];
    const minutes = distances.map((meters) => {
      const result = service.estimateLocal(origin, {
        lat: origin.lat + pointNorth(meters).lat,
        lng: origin.lng,
      });
      return result?.minutes ?? -1;
    });
    for (let i = 1; i < minutes.length; i += 1) {
      expect(minutes[i]).toBeGreaterThanOrEqual(minutes[i - 1]);
    }
  });

  it('不依赖网络：未配置高德也能出结果', () => {
    expect(service.amapConfigured).toBe(false);
    expect(service.estimateLocal(origin, { lat: origin.lat + 0.05, lng: origin.lng })).not.toBeNull();
  });
});
