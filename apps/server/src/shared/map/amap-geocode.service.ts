import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../cache/redis.module';
import type { LatLng } from './transport.service';

/**
 * 高德地理编码：地址 → 坐标。
 * 只用来「补全坐标」，不落 POI 的名称/图片等内容，避免触碰地图数据的展示限制。
 */
@Injectable()
export class AmapGeocodeService {
  private readonly logger = new Logger(AmapGeocodeService.name);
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

  /** 同一地址 30 天内不重复请求 */
  async geocode(address: string, city: string): Promise<LatLng | null> {
    if (!this.configured || !address.trim()) return null;

    const cacheKey = `zhilv:geo:${city}:${address}`;
    const cached = await this.redis.client.get(cacheKey);
    if (cached) {
      const [lat, lng] = cached.split(',').map(Number);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const url =
        `https://restapi.amap.com/v3/geocode/geo?key=${this.key}` +
        `&address=${encodeURIComponent(address)}&city=${encodeURIComponent(city)}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;

      const body = (await response.json()) as {
        status?: string;
        info?: string;
        infocode?: string;
        geocodes?: Array<{ location?: string }>;
      };
      if (body.status !== '1') {
        // 高德个人开发者有 QPS 限制，命中限流不是「查不到」，退避后重试一次
        if (isQuotaError(body.infocode ?? '', body.info ?? '')) {
          await sleep(500);
          return this.geocode(address, city);
        }
        this.logger.debug(`未匹配 ${city}/${address}: ${body.info}`);
        return null;
      }

      const location = body.geocodes?.[0]?.location;
      if (!location) return null;

      const [lngText, latText] = location.split(',');
      const lat = Number(latText);
      const lng = Number(lngText);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

      await this.redis.client.set(cacheKey, `${lat},${lng}`, 'EX', 30 * 24 * 3600);
      return { lat, lng };
    } catch (error) {
      this.logger.warn(`地理编码失败 ${city}/${address}: ${(error as Error).message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
/** 高德限流相关的 infocode：CUQPS_HAS_EXCEEDED_THE_LIMIT 等 */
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