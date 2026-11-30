import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminIdentity, AdminLoginResult, AdminOverview } from '@zhilv/contracts';
import { adminLoginSchema } from '@zhilv/contracts';
import { parseOrThrow } from '../../shared/common/validate';
import { extractToken } from '../../shared/auth/auth.module';
import { AdminGuard, CurrentAdmin, RequirePermission } from '../../shared/auth/admin.guard';
import type { AdminRequest } from '../../shared/auth/admin.guard';
import { AdminAuthService } from './admin-auth.service';
import { AdminAuthRepository } from './admin-auth.repository';

@Controller('admin/v1/auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  /** 后台登录：账号密码 */
  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown): Promise<AdminLoginResult> {
    const input = parseOrThrow(adminLoginSchema, body);
    return this.auth.login(input.username, input.password);
  }

  /** 当前后台身份与权限（刷新页面后恢复） */
  @Get('session')
  @UseGuards(AdminGuard)
  session(@CurrentAdmin() admin: AdminIdentity): AdminIdentity {
    return admin;
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  async logout(@Req() req: AdminRequest): Promise<{ ok: boolean }> {
    const token = extractToken(req.headers.authorization);
    if (token) await this.auth.logout(token);
    return { ok: true };
  }
}

/** 后台概览：用来验证权限守卫是否真的生效 */
@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminOverviewController {
  constructor(private readonly repo: AdminAuthRepository) {}

  @Get('overview')
  @RequirePermission('dashboard.read')
  overview(): Promise<AdminOverview> {
    return this.repo.overviewCounts();
  }
}