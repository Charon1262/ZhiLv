import { Injectable } from '@nestjs/common';
import type { AdminUserRow, AuditLogRow, DashboardMetrics } from '@zhilv/contracts';
import { AdminAnalyticsRepository } from './admin-analytics.repository';
import { AuditService } from '../../shared/audit/audit.module';
import { SessionService } from '../../shared/auth/session.service';
import { PhoneCryptoService } from '../../shared/crypto/phone-crypto.module';

@Injectable()
export class AdminAnalyticsService {
  constructor(
    private readonly repo: AdminAnalyticsRepository,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly crypto: PhoneCryptoService,
  ) {}

  async listUsers(params: {
    keyword?: string;
    status?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: AdminUserRow[]; total: number }> {
    const result = await this.repo.listUsers(params);
    return {
      total: result.total,
      items: result.items.map((row) => {
        const { phoneCipher, ...rest } = row;
        return {
          ...rest,
          // 手机号只在服务层解密并立刻脱敏，明文不出进程
          phoneMasked: phoneCipher ? this.maskCipher(phoneCipher) : null,
        };
      }),
    };
  }

  private maskCipher(cipher: string): string | null {
    try {
      return this.crypto.mask(this.crypto.decrypt(cipher));
    } catch {
      return null;
    }
  }

  /** 停用/解封游客账号；停用后立即踢下线，避免已登录会话继续使用 */
  async setUserStatus(
    userId: number,
    status: 'active' | 'disabled',
    adminId: number,
  ): Promise<{ ok: boolean }> {
    const ok = await this.repo.setUserStatus(userId, status);
    if (ok && status === 'disabled') {
      await this.sessions.destroyAllForUser(userId).catch(() => undefined);
    }
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: status === 'disabled' ? 'user.disable' : 'user.enable',
      targetType: 'app_user',
      targetId: userId,
    });
    return { ok };
  }

  listAuditLogs(params: {
    actorType?: string;
    action?: string;
    result?: string;
    from?: string;
    to?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: AuditLogRow[]; total: number }> {
    return this.repo.listAuditLogs(params);
  }

  metrics(days: number): Promise<DashboardMetrics> {
    return this.repo.metrics(days);
  }
}