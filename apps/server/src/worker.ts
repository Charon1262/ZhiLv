import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Worker, type Job } from 'bullmq';
import type { Condition } from '@zhilv/contracts';
import { AppModule } from './app.module';
import { ProfileService } from './modules/identity/profile/profile.service';
import { TripService } from './modules/planning/trip.service';
import { IntroService, type IntroGeneratePayload } from './modules/content/intro.service';
import { POI_INTRO_GENERATE_JOB, TRIP_GENERATE_JOB } from './shared/queue/queue.module';
import { AnalyticsService } from './shared/analytics/analytics.module';

/**
 * worker 进程：与 api 分开部署（docs/design/02.整体架构设计.md §2.4）。
 * 承载：方案生成、PDF 导出、内容同步、外链检测等耗时任务。
 */
const QUEUE_NAME = 'zhilv';

interface TripGeneratePayload {
  taskId: number;
  ownerId: number;
  condition: Condition;
  source: 'form' | 'chat' | 'import';
}

function parseRedisUrl(raw: string) {
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    username: url.username || undefined,
    db: url.pathname ? Number(url.pathname.replace('/', '') || 0) : 0,
  };
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('Worker');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const config = app.get(ConfigService);
  const tripService = app.get(TripService, { strict: false });
  const introService = app.get(IntroService, { strict: false });
  const analytics = app.get(AnalyticsService, { strict: false });
  // BullMQ 要求 maxRetriesPerRequest = null 的独立连接
  const connection = { ...parseRedisUrl(config.getOrThrow<string>('REDIS_URL')), maxRetriesPerRequest: null };

  const worker = new Worker(
    QUEUE_NAME,
    async (job: Job) => {
      logger.log(`收到任务 ${job.name}#${job.id}`);
      switch (job.name) {
        case TRIP_GENERATE_JOB: {
          const payload = job.data as TripGeneratePayload;
          await tripService.runGeneration(
            payload.taskId,
            payload.ownerId,
            payload.condition,
            payload.source,
          );
          return { taskId: payload.taskId };
        }

        case POI_INTRO_GENERATE_JOB: {
          const payload = job.data as IntroGeneratePayload;
          await introService.runGeneration(payload);
          return { taskId: payload.taskId };
        }

        case 'ping':
          return { pong: true, at: new Date().toISOString() };
        default:
          logger.warn(`未注册的任务类型: ${job.name}`);
          return null;
      }
    },
    { connection, concurrency: 2 },
  );

  worker.on('failed', (job, error) => {
    logger.error(`任务失败 ${job?.name}#${job?.id}: ${error.message}`);
  });

  logger.log(`worker 已启动，监听队列 "${QUEUE_NAME}"`);

  // 定时任务：清理到期注销账号（Q10 的 7 天冷静期）
  const profileService = app.get(ProfileService, { strict: false });
  const runCleanup = async () => {
    try {
      const result = await profileService.cleanupExpiredAccounts();
      if (result.anonymized > 0) {
        logger.log(
          `注销清理：匿名化 ${result.anonymized} 个，转交 ${result.transferred} 个行程，归档 ${result.archived} 个行程`,
        );
      }
    } catch (error) {
      logger.error(`清理注销账号失败: ${(error as Error).message}`);
    }
  };
  void runCleanup();
  const cleanupTimer = setInterval(() => void runCleanup(), 60 * 60 * 1000);

  const shutdown = async (signal: string) => {
    logger.log(`收到 ${signal}，正在关闭 ...`);
    await worker.close();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
