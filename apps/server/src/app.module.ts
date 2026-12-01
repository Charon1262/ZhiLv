import { Module } from '@nestjs/common';
import { WeatherModule } from './shared/weather/weather.module';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env';
import { DbModule } from './shared/db/db.module';
import { RedisModule } from './shared/cache/redis.module';
import { AuthModule } from './shared/auth/auth.module';
import { CryptoModule } from './shared/crypto/phone-crypto.module';
import { AdminAuthSharedModule } from './shared/auth/admin.guard';
import { AuditModule } from './shared/audit/audit.module';
import { AnalyticsModule } from './shared/analytics/analytics.module';
import { MapModule } from './shared/map/map.module';
import { LlmModule } from './shared/llm/llm.module';
import { QueueModule } from './shared/queue/queue.module';
import { StorageModule } from './shared/storage/s3.module';
import { ProposalModule } from './modules/planning/proposal/proposal.module';
import { HealthModule } from './shared/health/health.module';
import { HomeModule } from './modules/home/home.module';
import { IdentityModule } from './modules/identity/identity.module';
import { PlanningModule } from './modules/planning/planning.module';
import { TravelModule } from './modules/travel/travel.module';
import { ContentModule } from './modules/content/content.module';
import { GovernanceModule } from './modules/governance/governance.module';

/**
 * 模块划分与 docs/design/01.功能模块梳理.md 的 5 域 20 模块一一对应。
 * 单体应用内按域隔离，禁止跨域直接访问对方的表（走各自的 service）。
 */
@Module({
  imports: [
    WeatherModule,
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env.local', '.env'],
      validate: validateEnv,
    }),
    DbModule,
    RedisModule,
    CryptoModule,
    AdminAuthSharedModule,
    AuditModule,
    AnalyticsModule,
    MapModule,
    LlmModule,
    QueueModule,
    StorageModule,
    AuthModule,
    HealthModule,
    ProposalModule,
    HomeModule,
    IdentityModule,
    PlanningModule,
    TravelModule,
    ContentModule,
    GovernanceModule,
  ],
})
export class AppModule {}
