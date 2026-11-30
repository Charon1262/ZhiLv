import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { parseCorsOrigins } from './config/env';
import { ResponseInterceptor } from './shared/common/response.interceptor';
import { AllExceptionsFilter } from './shared/common/all-exceptions.filter';
import { traceIdMiddleware } from './shared/common/trace.middleware';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  const config = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  // 统一前缀：C 端 /api/v1/**，后台 /api/admin/v1/**（见 04 §1.1）
  app.setGlobalPrefix('api');

  app.enableCors({
    origin: parseCorsOrigins(config.get<string>('CORS_ORIGINS') ?? ''),
    credentials: true,
  });

  // 头像走 base64 JSON 上传（前端已压到 512px），默认 100kb 不够用
  app.useBodyParser('json', { limit: '4mb' });
  app.use(traceIdMiddleware);
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  // 参数校验由各控制器用 zod 在入口处完成（契约定义在 @zhilv/contracts），
  // 不使用 class-validator，避免同一份规则维护两套。

  app.enableShutdownHooks();

  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port, '0.0.0.0');
  logger.log(`知旅 API 已启动: http://localhost:${port}/api/v1/health`);
}

void bootstrap();
