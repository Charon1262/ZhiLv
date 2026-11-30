import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AdminIdentity, AdminUserRow, AuditLogRow, DashboardMetrics } from '@zhilv/contracts';
import { AdminGuard, CurrentAdmin, RequirePermission } from '../../shared/auth/admin.guard';
import { AdminAnalyticsService } from './admin-analytics.service';

/** M19 日志与账号治理 */
@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminGovernanceController {
  constructor(private readonly service: AdminAnalyticsService) {}

  @Get('users')
  @RequirePermission('gov.user.read')
  users(
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ items: AdminUserRow[]; total: number }> {
    return this.service.listUsers({
      keyword: keyword || undefined,
      status: status || undefined,
      page: Math.max(1, Number(page) || 1),
      pageSize: Math.min(50, Math.max(1, Number(pageSize) || 20)),
    });
  }

  @Post('users/:id/disable')
  @HttpCode(200)
  @RequirePermission('gov.user.manage')
  disable(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    return this.service.setUserStatus(id, 'disabled', admin.id);
  }

  @Post('users/:id/enable')
  @HttpCode(200)
  @RequirePermission('gov.user.manage')
  enable(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    return this.service.setUserStatus(id, 'active', admin.id);
  }

  @Get('audit-logs')
  @RequirePermission('gov.audit.read')
  logs(
    @Query('actorType') actorType?: string,
    @Query('action') action?: string,
    @Query('result') result?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ items: AuditLogRow[]; total: number }> {
    return this.service.listAuditLogs({
      actorType: actorType || undefined,
      action: action || undefined,
      result: result || undefined,
      from: from || undefined,
      to: to || undefined,
      page: Math.max(1, Number(page) || 1),
      pageSize: Math.min(50, Math.max(1, Number(pageSize) || 20)),
    });
  }
}

/** M20 看板 */
@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminDashboardController {
  constructor(private readonly service: AdminAnalyticsService) {}

  @Get('dashboard')
  @RequirePermission('dashboard.read')
  dashboard(@Query('days') days?: string): Promise<DashboardMetrics> {
    return this.service.metrics(Number(days) || 7);
  }
}