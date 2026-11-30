import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../cache/redis.module';

export interface AmapPoiDetail {
  /** 高德 POI id，用作 vendor_ref */
  id: string;
  name: string;
  address: string | null;
  /** 营业时间，可能很长，调用方需要裁剪 */
  openHours: string | null;
  tel: string | null;
  /** 高德地点详情页，用于「外部链接」跳转（不复制其内容） */
  pageUrl: string;
}

/**
 * 高德 POI 检索。
 * 只取地址、营业时间这类基础信息，并把高德的地点页作为外链跳转——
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

  /** 按名称 + 城市检索；结果缓存 30 天，避免重复消耗配额 */
  async search(name: string, city: string): Promise<AmapPoiDetail | null> {
    if (!this.configured || !name.trim()) return null;

    const cacheKey = `zhilv:amap:poi:${city}:${name}`;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as AmapPoiDetail;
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
      if (!response.ok) return null;

      const body = (await response.json()) as {
        status?: string;
        info?: string;
        infocode?: string;
        pois?: Array<{
          id?: string;
          name?: string;
          address?: string | string[];
          business?: { opentime_week?: string; tel?: string };
        }>;
      };

      if (body.status !== '1') {
        if (isQuotaError(body.infocode ?? '', body.info ?? '')) {
          await sleep(600);
          return this.search(name, city);
        }
        return null;
      }

      const poi = body.pois?.[0];
      if (!poi?.id) return null;

      const address = typeof poi.address === 'string' && poi.address.trim() ? poi.address.trim() : null;
      const hours = poi.business?.opentime_week?.trim() || null;

      const detail: AmapPoiDetail = {
        id: poi.id,
        name: poi.name ?? name,
        address,
        openHours: hours,
        tel: poi.business?.tel?.trim() || null,
        pageUrl: `https://www.amap.com/place/${poi.id}`,
      };

      await this.redis.client.set(cacheKey, JSON.stringify(detail), 'EX', 30 * 24 * 3600);
      return detail;
    } catch (error) {
      this.logger.warn(`高德 POI 检索失败 ${city}/${name}: ${(error as Error).message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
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
