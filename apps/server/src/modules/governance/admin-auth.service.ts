import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { ErrorCode } from '@zhilv/contracts';
import type { AdminIdentity, AdminLoginResult } from '@zhilv/contracts';
import { AdminAuthRepository } from './admin-auth.repository';
import { AdminSessionService } from '../../shared/auth/admin-session.service';

/**
 * 后台登录：密码用 scrypt（Node 内置，不引第三方库）。
 * 存储格式：scrypt$<saltHex>$<hashHex>，比对用 timingSafeEqual 防时序侧信道。
 */
@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name);

  constructor(
    private readonly repo: AdminAuthRepository,
    private readonly sessions: AdminSessionService,
  ) {}

  async login(username: string, password: string): Promise<AdminLoginResult> {
    const admin = await this.repo.findByUsername(username);
    // 账号不存在与密码错误返回同一提示，避免枚举账号
    if (!admin || !this.verify(password, admin.password_hash)) {
      throw new UnauthorizedException({
        code: ErrorCode.Unauthorized,
        message: '账号或密码不正确',
      });
    }
    if (admin.status !== 'active') {
      throw new UnauthorizedException({ code: ErrorCode.AccountDisabled, message: '该后台账号已停用' });
    }

    const identity = await this.buildIdentity(admin.id, admin.username, admin.display_name);
    const { token } = await this.sessions.create(identity);
    await this.repo.touchLogin(admin.id);

    this.logger.log(`后台登录成功 adminId=${admin.id} 权限数=${identity.permissions.length}`);
    return { token, expiresIn: this.sessions.sessionTtlSeconds, admin: identity };
  }

  async logout(token: string): Promise<void> {
    await this.sessions.destroy(token);
  }

  async session(token: string): Promise<AdminIdentity | null> {
    return this.sessions.get(token);
  }

  private async buildIdentity(
    id: number,
    username: string,
    displayName: string,
  ): Promise<AdminIdentity> {
    const [roles, permissions] = await Promise.all([
      this.repo.listRoleCodes(id),
      this.repo.listPermissionCodes(id),
    ]);
    return { id, username, displayName, roles, permissions };
  }

  private verify(password: string, stored: string): boolean {
    const parts = stored.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    try {
      const salt = Buffer.from(parts[1], 'hex');
      const expected = Buffer.from(parts[2], 'hex');
      const actual = scryptSync(password, salt, expected.length);
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
}