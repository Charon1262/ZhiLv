import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { DestinationWeather, WeatherDay } from '@zhilv/contracts';
import { ErrorCode } from '@zhilv/contracts';
import { DbService } from '../db/db.module';
import { OpenMeteoService, describeCode } from './open-meteo.service';

/**
 * 城市天气。
 *
 * 行程页可能早于或晚于预报窗口，所以只返回真实的 7 天预报 + forecastUntil，
 * 由前端决定展示「出行当天天气」还是「当前天气 + 临近再看」，不在这里编造数据。
 */
@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);

  constructor(
    private readonly db: DbService,
    private readonly openMeteo: OpenMeteoService,
  ) {}

  /** 按目的地 id 或城市名（中文）查询 */
  async get(options: { destinationId?: number; city?: string }): Promise<DestinationWeather> {
    const row = await this.findDestination(options);
    if (!row) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '城市不存在' });
    }
    if (row.center_lat === null || row.center_lng === null) {
      // 城市坐标是天气的前提；缺失时明确报错，由后台补坐标
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: `${row.name} 缺少坐标，暂无法查询天气`,
      });
    }

    const weather = await this.openMeteo.fetch(row.center_lat, row.center_lng);
    const now = describeCode(weather.code);
    const today = weather.days[0] ?? null;

    return {
      destinationId: row.id,
      city: row.name,
      now: { temperature: weather.temperature, text: now.text, icon: now.icon },
      today,
      days: weather.days,
      forecastUntil: (weather.days[weather.days.length - 1] as WeatherDay | undefined)?.date ?? '',
      fetchedAt: weather.fetchedAt,
      cached: weather.cached,
    };
  }

  /** 行程页：按城市名批量取，前端只需要第一个城市的天气 */
  async getFirstOf(cities: string[]): Promise<DestinationWeather | null> {
    for (const city of cities) {
      try {
        return await this.get({ city });
      } catch (error) {
        this.logger.warn(`城市天气不可用 ${city}: ${(error as Error).message}`);
      }
    }
    return null;
  }

  private async findDestination(options: {
    destinationId?: number;
    city?: string;
  }): Promise<{ id: number; name: string; center_lat: number | null; center_lng: number | null } | null> {
    if (options.destinationId) {
      const { rows } = await this.db.query(
        `select id, name, center_lat::float8 as center_lat, center_lng::float8 as center_lng
           from destination where id = $1 and status = 'open'`,
        [options.destinationId],
      );
      return (rows[0] as never) ?? null;
    }
    if (options.city) {
      const { rows } = await this.db.query(
        `select id, name, center_lat::float8 as center_lat, center_lng::float8 as center_lng
           from destination where name = $1 and status = 'open'`,
        [options.city],
      );
      return (rows[0] as never) ?? null;
    }
    return null;
  }
}
