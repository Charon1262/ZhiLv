import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  acceptAgreementSchema,
  loginSchema,
  requestCodeSchema,
  type AgreementInfo,
  type LoginResult,
  type RequestCodeResult,
  type SessionInfo,
} from '@zhilv/contracts';
import { AuthService } from './auth.service';
import { parseOrThrow } from '../../../shared/common/validate';
import { CurrentUser, extractToken, SessionGuard } from '../../../shared/auth/auth.module';
import type { TracedRequest } from '../../../shared/common/trace.middleware';

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** 发送验证码：当前为固定测试码（ADR-13） */
  @Post('v1/auth/code')
  @HttpCode(200)
  requestCode(@Body() body: unknown, @Req() req: Request): Promise<RequestCodeResult> {
    const input = parseOrThrow(requestCodeSchema, body);
    return this.auth.requestCode(input.phone, req.ip ?? 'unknown');
  }

  /** 手机号 + 验证码登录；首次登录自动建号 */
  @Post('v1/auth/login')
  @HttpCode(200)
  login(@Body() body: unknown, @Req() req: Request): Promise<LoginResult> {
    const input = parseOrThrow(loginSchema, body);
    return this.auth.login(input, req.ip ?? 'unknown');
  }

  /** 退出登录：删除服务端会话 */
  @Post('v1/auth/logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(@Req() req: TracedRequest): Promise<{ ok: boolean }> {
    const token = extractToken(req.headers.authorization);
    if (token) await this.auth.logout(token);
    return { ok: true };
  }

  /** 当前登录态 */
  @Get('v1/auth/session')
  @UseGuards(SessionGuard)
  session(@Req() req: TracedRequest): Promise<SessionInfo> {
    return this.auth.getSession(extractToken(req.headers.authorization) as string);
  }

  /** 当前协议版本（登录前需展示） */
  @Get('v1/agreements/current')
  agreement(): AgreementInfo {
    return this.auth.getAgreement();
  }

  /** 协议版本更新后重新确认（FR-USER-04） */
  @Post('v1/agreements/accept')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  accept(
    @Body() body: unknown,
    @CurrentUser() user: { id: number } | undefined,
  ): Promise<AgreementInfo> {
    const input = parseOrThrow(acceptAgreementSchema, body);
    return this.auth.acceptAgreement(user!.id, input.version);
  }
}
