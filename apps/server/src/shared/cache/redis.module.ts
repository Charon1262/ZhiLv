import { Global, Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Redis 连接：会话、验证码、任务进度、限流。
 * 注意：BullMQ 需要 maxRetriesPerRequest=null 的独立连接，见 worker.ts。
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    this.client.on('error', (error) => this.logger.warn(`Redis 连接异常: ${error.message}`));
  }

  async onModuleInit(): Promise<void> {
    const pong = await this.client.ping();
    this.logger.log(`Redis 已连接（${pong}）`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.client.ping()) === 'PONG';
    } catch (error) {
      this.logger.warn(`Redis 健康检查失败: ${(error as Error).message}`);
      return false;
    }
  }

  /** 会话键，登录态存放于此（ADR-06：服务端会话，不用 JWT） */
  static sessionKey(token: string): string {
    return `zhilv:sess:${token}`;
  }
}

@Global()
@Module({
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
