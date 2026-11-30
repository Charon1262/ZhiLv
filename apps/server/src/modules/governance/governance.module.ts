import { Module } from '@nestjs/common';
import { AdminDashboardController, AdminGovernanceController } from './admin-analytics.controller';
import { AdminAnalyticsRepository } from './admin-analytics.repository';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminAuthController, AdminOverviewController } from './admin-auth.controller';
import { AdminAuthRepository } from './admin-auth.repository';
import { AdminAuthService } from './admin-auth.service';

/**
 * D5 运营治理域：M18 后台账号与权限、M19 账号治理与操作日志、M20 看板与埋点。
 */
@Module({
  controllers: [
    AdminAuthController,
    AdminOverviewController,
    AdminGovernanceController,
    AdminDashboardController,
  ],
  providers: [AdminAuthRepository, AdminAuthService, AdminAnalyticsRepository, AdminAnalyticsService],
  exports: [AdminAuthService, AdminAuthRepository, AdminAnalyticsService],
})
export class GovernanceModule {}