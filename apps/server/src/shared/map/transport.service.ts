import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../cache/redis.module';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface TransportEstimate {
  mode: '步行' | '地铁' | '公交' | '驾车';
  minutes: number;
  /** 估算依据，写进节点说明便于追溯 */
  basis: 'coords' | 'amap' | 'heuristic';
}

const EARTH_RADIUS_M = 6_371_000;

/**
 * 交通耗时估算。
 *
 * 优先用点位坐标算直线距离再按时速折算；没有坐标时退回按节点类型的固定值。
 * 之所以先做本地计算而不是直接调地图 API：
 *  - 地图开放平台的 POI 数据不能落库，但「路径规划」允许调用，坐标是路径规划的前提；
 *  - 本地方案零配额消耗、无网络依赖，配合同城尺度误差可接受；
 *  - 配了 AMAP_KEY 时可用它精修（含换乘、实时路况），未配置也不影响可用性。
 */
@Injectable()
export class TransportService {
  private readonly logger = new Logger(TransportService.name);

  constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.amapKey = config.get<string>('AMAP_KEY') ?? '';
  }

  private readonly amapKey: string;

  get amapConfigured(): boolean {
    return this.amapKey.trim().length > 0;
  }

  /**
   * 估算两点之间的交通。
   * from/to 缺坐标时返回 null，由调用方走固定值兜底。
   */
  async estimate(from: LatLng | null, to: LatLng | null): Promise<TransportEstimate | null> {
    if (!from || !to) return null;

    const meters = haversine(from, to);
    // 同城内 30km 以上基本是跨城，按驾车估算
    if (meters >= 30_000) {
      return { mode: '驾车', minutes: Math.round((meters / 1000 / 55) * 60) + 10, basis: 'coords' };
    }

    // 1.5km 内步行；1.5–12km 公共交通；更远打车
    if (meters <= 1_500) {
      return { mode: '步行', minutes: Math.max(5, Math.round((meters / 1000 / 4.5) * 60)), basis: 'coords' };
    }

    if (meters <= 12_000) {
      const provider = this.amapConfigured ? await this.amapTransit(from, to) : null;
      if (provider) return provider;
      // 地铁含进出站与候车，按 18km/h 折算再加 8 分钟固定开销
      return {
        mode: '地铁',
        minutes: Math.round((meters / 1000 / 18) * 60) + 8,
        basis: 'coords',
      };
    }

    const provider = this.amapDriving(from, to);
    const result = await provider;
    if (result) return result;
    return {
      mode: '驾车',
      minutes: Math.round((meters / 1000 / 25) * 60) + 5,
      basis: 'coords',
    };
  }

  /**
   * 纯本地估算：不查网络、不用 Redis，供行程生成器同步调用。
   * 生成一单要算十来个路段，逐个走网络会把 3 秒的生成拖到几十秒，得不偿失。
   */
  estimateLocal(from: LatLng | null, to: LatLng | null): TransportEstimate | null {
    if (!from || !to) return null;
    const meters = haversine(from, to);

    if (meters >= 30_000) {
      return { mode: '驾车', minutes: Math.round((meters / 1000 / 55) * 60) + 10, basis: 'coords' };
    }
    if (meters <= 1_500) {
      return {
        mode: '步行',
        minutes: Math.max(5, Math.round((meters / 1000 / 4.5) * 60)),
        basis: 'coords',
      };
    }
    if (meters <= 12_000) {
      return {
        mode: '地铁',
        minutes: Math.round((meters / 1000 / 18) * 60) + 8,
        basis: 'coords',
      };
    }
    return { mode: '驾车', minutes: Math.round((meters / 1000 / 25) * 60) + 5, basis: 'coords' };
  }

  /**
   * 生成后校正：用真实路网重算单段交通。
   * 与 estimateLocal 的分工是——生成本身不等网络，选完点位后再回来修正这几段，
   * 这样既不会拖慢生成，也不会把「直线距离」当成最终结果。
   *
   * 调用方需自己控制总预算：本方法只保证单段最多等 timeoutMs。
   */
  async refine(
    from: LatLng,
    to: LatLng,
    currentMode: string,
    cityName: string,
    timeoutMs = 2_500,
  ): Promise<TransportEstimate | null> {
    const meters = haversine(from, to);
    // 300 米内走不走都差不多，没必要消耗配额
    if (meters < 300) return null;

    const endpoint = this.pickEndpoint(currentMode, meters, cityName);
    const cacheKey = `zhilv:route:${endpoint.kind}:${cityName}:${keyOf(from)}:${keyOf(to)}`;

    let minutes: number | null = null;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      const value = Number(cached);
      if (Number.isFinite(value) && value > 0) minutes = value;
    }

    if (minutes === null) {
      const url =
        `https://restapi.amap.com/v3/direction/${endpoint.kind}?key=${this.amapKey}` +
        `&origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}${endpoint.extra}`;
      minutes = await this.fetchMinutes(url, endpoint.kind, timeoutMs);
      if (minutes === null) return null;
    }

    // 步行超过 45 分钟就不该再叫「步行」——西湖绕一圈就是这种情况，
    // 直线 3.6km 实际要走 6.2km，让用户拖着行李走 84 分钟是荒谬的。
    // 这个判断必须放在缓存之后，否则早期缓存的错误结果会一直生效。
    if (endpoint.kind === 'walking' && minutes > 45) {
      const fallback = await this.refine(from, to, '地铁', cityName, timeoutMs);
      if (fallback) return fallback;
    }

    if (!cached) {
      await this.redis.client.set(cacheKey, String(minutes), 'EX', 7 * 24 * 3600);
    }
    return { mode: endpoint.mode, minutes, basis: 'amap' };
  }

  /**
   * 按当前交通方式与距离选接口。
   * 地铁必须用公交换乘接口——拿驾车耗时当地铁会让行程严重超时，
   * 而且公交接口要求城市参数，调用方需传入城市名。
   */
  private pickEndpoint(
    mode: string,
    meters: number,
    cityName: string,
  ): { kind: string; mode: '步行' | '地铁' | '公交' | '驾车'; extra: string } {
    if (mode === '步行' && meters <= 5_000) {
      return { kind: 'walking', mode: '步行', extra: '' };
    }
    if ((mode === '地铁' || mode === '公交') && cityName) {
      return {
        kind: 'transit/integrated',
        mode: '地铁',
        extra: `&city=${encodeURIComponent(cityName)}&strategy=0`,
      };
    }
    return { kind: 'driving', mode: '驾车', extra: '&strategy=0' };
  }

  /** 高德公交路径规划（含换乘），带 Redis 缓存避免重复消耗配额 */
  private async amapTransit(from: LatLng, to: LatLng): Promise<TransportEstimate | null> {
    const cacheKey = `zhilv:transport:transit:${keyOf(from)}:${keyOf(to)}`;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      const minutes = Number(cached);
      return Number.isFinite(minutes) ? { mode: '地铁', minutes, basis: 'amap' } : null;
    }

    const url =
      `https://restapi.amap.com/v3/direction/transit/integrated?key=${this.amapKey}` +
      `&origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}&city=${''}&strategy=0`;

    const minutes = await this.fetchMinutes(url, 'transit');
    if (minutes === null) return null;

    await this.redis.client.set(cacheKey, String(minutes), 'EX', 7 * 24 * 3600);
    return { mode: '地铁', minutes, basis: 'amap' };
  }

  /** 高德驾车路径规划（远距离场景） */
  private async amapDriving(from: LatLng, to: LatLng): Promise<TransportEstimate | null> {
    const cacheKey = `zhilv:transport:driving:${keyOf(from)}:${keyOf(to)}`;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      const minutes = Number(cached);
      return Number.isFinite(minutes) ? { mode: '驾车', minutes, basis: 'amap' } : null;
    }

    const url =
      `https://restapi.amap.com/v3/direction/driving?key=${this.amapKey}` +
      `&origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}&strategy=0`;

    const minutes = await this.fetchMinutes(url, 'driving');
    if (minutes === null) return null;

    await this.redis.client.set(cacheKey, String(minutes), 'EX', 7 * 24 * 3600);
    return { mode: '驾车', minutes, basis: 'amap' };
  }

  /** 高德返回的 duration 单位是秒，统一换算成分钟 */
  private async fetchMinutes(
    url: string,
    kind: string,
    timeoutMs = 4_000,
  ): Promise<number | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;
      const body = (await response.json()) as {
        status?: string;
        info?: string;
        infocode?: string;
        route?: {
          paths?: Array<{ duration?: string }>;
          transits?: Array<{ duration?: string }>;
        };
      };
      if (body.status !== '1') {
        // 限流不是「没有路线」，退避后重试一次；真正无路可走才返回 null
        if (isQuotaError(body.infocode ?? '', body.info ?? '')) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          return this.fetchMinutes(url, kind, timeoutMs);
        }
        return null;
      }

      // 驾车/步行用 paths[].duration，公交换乘用 transits[].duration，单位都是秒
      const seconds = Number(
        body.route?.paths?.[0]?.duration ?? body.route?.transits?.[0]?.duration ?? 0,
      );
      if (!Number.isFinite(seconds) || seconds <= 0) return null;

      const minutes = Math.max(1, Math.round(seconds / 60));
      // 公交接口对短距离常返回极端值，超出 4 小时视为无效
      return minutes > 240 ? null : minutes;
    } catch (error) {
      this.logger.warn(`高德${kind} 调用失败，回退本地估算: ${(error as Error).message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

function keyOf(point: LatLng): string {
  return `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
}

/** 球面距离（米） */
export function haversine(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const lat1 = a.lat * rad;
  const lat2 = b.lat * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
function isQuotaError(infocode: string, info: string): boolean {
  return (
    infocode === '10021' ||
    infocode === '10029' ||
    infocode === '10044' ||
    /CUQPS|LIMIT|QUOTA/i.test(info)
  );
}