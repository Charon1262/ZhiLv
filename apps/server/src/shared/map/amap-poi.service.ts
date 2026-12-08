import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../cache/redis.module';

export interface AmapPoiDetail {
  /** 高德 POI id，用作 vendor_ref */
  id: string;
  name: string;
  address: string | null;
  /** 高德城市名（如「上海市」），用于攻略导入的城市一致性判定 */
  cityName: string | null;
  /** 高德分类码（如 110000），用于类型映射 */
  typecode: string | null;
  lat: number | null;
  lng: number | null;
  /** 营业时间，可能很长，调用方需要裁剪 */
  openHours: string | null;
  tel: string | null;
  /** 高德地点详情页，用于「外部链接」跳转（不复制其内容） */
  pageUrl: string;
}

/**
 * 检索结果三态：
 * - found：拿到点位
 * - not_found：高德正常响应但没有结果（点位可能不存在）
 * - unavailable：未配置 / 限流 / 网络失败（不能据此判定点位不存在）
 * 攻略导入需要区分后两者：前者标「未核实」，后者整体降级并提示。
 */
export type AmapLookup =
  | { state: 'found'; detail: AmapPoiDetail }
  | { state: 'not_found' }
  | { state: 'unavailable' };

/**
 * 基础字段缓存时长（秒）。
 *
 * 高德开放平台服务协议 3.5 禁止缓存服务数据，这里的短期缓存属于既有实现的折中：
 * 仅缓存地址、营业时间这类基础字段，且控制在 10 分钟内，避免攻略导入等批量场景重复消耗配额。
 * 图片路径完全不缓存（见 amap-photo.service.ts）。
 */
const CACHE_TTL_SECONDS = 10 * 60;

/**
 * 高德 POI 检索。
 * 只取地址、营业时间、坐标这类基础信息，并把高德的地点页作为外链跳转——
 * 名称、评分、图片、评价不落库，避免把第三方内容当成自有内容展示。
 */
@Injectable()
export class AmapPoiService {
  private readonly logger = new Logger(AmapPoiService.name);
  private readonly key: string;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.key = config.get<string>('AMAP_KEY') ?? '';
  }

  get configured(): boolean {
    return this.key.trim().length > 0;
  }

  /** 兼容旧调用方（内容补全）：只关心有没有查到 */
  async search(name: string, city: string): Promise<AmapPoiDetail | null> {
    const result = await this.lookup(name, city);
    return result.state === 'found' ? result.detail : null;
  }

  /** 带状态的检索；结果按 CACHE_TTL_SECONDS 短期缓存，避免重复消耗配额 */
  async lookup(name: string, city: string, attempt = 0): Promise<AmapLookup> {
    if (!this.configured || !name.trim()) return { state: 'unavailable' };

    // 缓存 key 带版本段：结构或策略变过时旧缓存不能复用（v3 起缓存只保留 10 分钟）
    const cacheKey = `zhilv:amap:poi:v3:${city}:${name}`;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as AmapPoiDetail;
        return { state: 'found', detail: normalizeDetail(parsed) };
      } catch {
        // 缓存坏了就当没有
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url =
        `https://restapi.amap.com/v5/place/text?key=${this.key}` +
        `&keywords=${encodeURIComponent(name)}` +
        `&region=${encodeURIComponent(city)}` +
        `&city_limit=true&show_fields=business&page_size=1`;

      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return { state: 'unavailable' };

      const body = (await response.json()) as {
        status?: string;
        info?: string;
        infocode?: string;
        pois?: Array<{
          id?: string;
          name?: string;
          address?: string | string[];
          location?: string;
          typecode?: string;
          type?: string;
          cityname?: string;
          city?: string;
          business?: { opentime_week?: string; tel?: string };
        }>;
      };

      if (body.status !== '1') {
        // 高德个人开发者有 QPS 限制：命中限流是「暂时查不了」，退避后重试一次
        if (isQuotaError(body.infocode ?? '', body.info ?? '')) {
          if (attempt === 0) {
            await sleep(600);
            return this.lookup(name, city, 1);
          }
          return { state: 'unavailable' };
        }
        return { state: 'not_found' };
      }

      const poi = body.pois?.[0];
      if (!poi?.id) return { state: 'not_found' };

      const [lat, lng] = parseLocation(poi.location);
      const detail: AmapPoiDetail = {
        id: poi.id,
        name: poi.name ?? name,
        address: typeof poi.address === 'string' && poi.address.trim() ? poi.address.trim() : null,
        cityName: poi.cityname?.trim() || null,
        typecode: poi.typecode?.trim() || poi.type?.trim() || null,
        lat,
        lng,
        openHours: poi.business?.opentime_week?.trim() || null,
        tel: poi.business?.tel?.trim() || null,
        pageUrl: `https://www.amap.com/place/${poi.id}`,
      };

      await this.redis.client.set(cacheKey, JSON.stringify(detail), 'EX', CACHE_TTL_SECONDS);
      return { state: 'found', detail };
    } catch (error) {
      this.logger.warn(`高德 POI 检索失败 ${city}/${name}: ${(error as Error).message}`);
      return { state: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 老缓存里可能缺新字段，读出来时补齐默认值 */
function normalizeDetail(detail: AmapPoiDetail): AmapPoiDetail {
  return {
    id: detail.id,
    name: detail.name,
    address: detail.address ?? null,
    cityName: detail.cityName ?? null,
    typecode: detail.typecode ?? null,
    lat: detail.lat ?? null,
    lng: detail.lng ?? null,
    openHours: detail.openHours ?? null,
    tel: detail.tel ?? null,
    pageUrl: detail.pageUrl ?? `https://www.amap.com/place/${detail.id}`,
  };
}

/** 高德返回 "lng,lat" */
function parseLocation(location: string | undefined): [number | null, number | null] {
  if (!location) return [null, null];
  const [lngText, latText] = location.split(',');
  const lat = Number(latText);
  const lng = Number(lngText);
  const valid = Number.isFinite(lat) && Number.isFinite(lng);
  return valid ? [lat, lng] : [null, null];
}

function isQuotaError(infocode: string, info: string): boolean {
  return (
    infocode === '10021' ||
    infocode === '10029' ||
    infocode === '10044' ||
    /CUQPS|LIMIT|QUOTA/i.test(info)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
