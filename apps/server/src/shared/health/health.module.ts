import { Controller, Get, Module } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import { RedisService } from '../../shared/cache/redis.module';

@Controller('v1/health')
export class HealthController {
  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
  ) {}

  /** 无鉴权：供负载均衡与本地联调探测 */
  @Get()
  async check() {
    const [dbOk, redisOk] = await Promise.all([this.db.ping(), this.redis.ping()]);
    const healthy = dbOk && redisOk;

    return {
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      checks: {
        database: { ok: dbOk },
        redis: { ok: redisOk },
      },
      version: process.env.npm_package_version ?? '0.1.0',
    };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
