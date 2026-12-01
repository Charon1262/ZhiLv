import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { WeatherDay, WeatherIcon } from '@zhilv/contracts';
import { ErrorCode } from '@zhilv/contracts';
import { RedisService } from '../cache/redis.module';

export interface OpenMeteoResult {
  temperature: number;
  code: number;
  days: WeatherDay[];
  fetchedAt: string;
}

/** WMO 天气码 → 展示分类。分组是给用户看的，不必一一对应原始码 */
const ICON_BY_CODE: Array<{ test: (code: number) => boolean; icon: WeatherIcon; text: string }> = [
  { test: (c) => c === 0, icon: 'sunny', text: '晴' },
  { test: (c) => c === 1 || c === 2, icon: 'partly', text: '多云' },
  { test: (c) => c === 3, icon: 'cloudy', text: '阴' },
  { test: (c) => c === 45 || c === 48, icon: 'fog', text: '雾' },
  { test: (c) => c >= 51 && c <= 57, icon: 'drizzle', text: '小雨' },
  { test: (c) => c >= 61 && c <= 65, icon: 'rain', text: '雨' },
  { test: (c) => c === 66 || c === 67, icon: 'rain', text: '冻雨' },
  { test: (c) => c >= 71 && c <= 77, icon: 'snow', text: '雪' },
  { test: (c) => c >= 80 && c <= 82, icon: 'rain', text: '阵雨' },
  { test: (c) => c === 85 || c === 86, icon: 'snow', text: '阵雪' },
  { test: (c) => c >= 95 && c <= 99, icon: 'thunder', text: '雷雨' },
];

export function describeCode(code: number): { icon: WeatherIcon; text: string } {
  const hit = ICON_BY_CODE.find((item) => item.test(code));
  return hit ? { icon: hit.icon, text: hit.text } : { icon: 'cloudy', text: '未知' };
}

/**
 * Open-Meteo 天气。
 *
 * 缓存 30 分钟：天气不会分钟级变化，而城市页/行程页都会读，不缓存会放大外部调用。
 * 外部服务不可用时抛 503，由前端降级为不显示天气卡片——不编数据。
 */
@Injectable()
export class OpenMeteoService {
  private readonly logger = new Logger(OpenMeteoService.name);
  private readonly ttlSeconds = 30 * 60;

  constructor(private readonly redis: RedisService) {}

  /** 按经纬度取当前天气 + 7 天预报 */
  async fetch(lat: number, lng: number): Promise<OpenMeteoResult & { cached: boolean }> {
    // 坐标按 3 位小数归并（约 100 米），同城多次请求命中同一份缓存
    const key = `zhilv:weather:${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cached = await this.redis.client.get(key);
    if (cached) {
      try {
        return { ...(JSON.parse(cached) as OpenMeteoResult), cached: true };
      } catch {
        // 缓存损坏当作未命中
      }
    }

    const url =
      'https://api.open-meteo.com/v1/forecast' +
      `?latitude=${lat}&longitude=${lng}` +
      '&current=temperature_2m,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FShanghai&forecast_days=7';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const body = (await response.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: Array<number | null>;
        };
      };

      const daily = body.daily;
      if (!daily?.time?.length) throw new Error('返回缺少 daily 数据');

      const days: WeatherDay[] = daily.time.map((date, index) => {
        const code = daily.weather_code?.[index] ?? 0;
        const { icon, text } = describeCode(code);
        return {
          date,
          min: Math.round(daily.temperature_2m_min?.[index] ?? 0),
          max: Math.round(daily.temperature_2m_max?.[index] ?? 0),
          text,
          icon,
          precipitation: daily.precipitation_probability_max?.[index] ?? null,
        };
      });

      const result: OpenMeteoResult = {
        temperature: Math.round(body.current?.temperature_2m ?? days[0].max),
        code: body.current?.weather_code ?? (daily.weather_code?.[0] ?? 0),
        days,
        fetchedAt: new Date().toISOString(),
      };

      await this.redis.client.set(key, JSON.stringify(result), 'EX', this.ttlSeconds);
      return { ...result, cached: false };
    } catch (error) {
      this.logger.warn(`天气获取失败 ${lat},${lng}: ${(error as Error).message}`);
      throw new ServiceUnavailableException({
        code: ErrorCode.InternalError,
        message: '天气服务暂不可用',
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
