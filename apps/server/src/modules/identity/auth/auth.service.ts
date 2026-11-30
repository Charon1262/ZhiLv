import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AgreementInfo,
  LoginInput,
  LoginResult,
  PendingDeactivation,
  RequestCodeResult,
  SessionInfo,
  SessionUser,
} from '@zhilv/contracts';
import { AuthRepository, type AppUserRow } from './auth.repository';
import { PhoneCryptoService } from '../../../shared/crypto/phone-crypto.module';
import { SessionService } from '../../../shared/auth/session.service';
import { RedisService } from '../../../shared/cache/redis.module';

/**
 * M01 账号与身份。
 * 规则来源：
 * - BR-09 手机号为唯一标识（同一手机号仅一个账号）
 * - ADR-12 手机号密文 + HMAC 索引
 * - ADR-13 / TQ-11 资质到位前使用固定测试码
 * - FR-USER-04 协议版本变化需重新确认
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly testCodeMode: boolean;
  private readonly testCode: string;
  private readonly agreementVersion: string;
  private readonly agreementEffectiveAt: string;
  private readonly codeRateLimit: number;
  private readonly codeRateWindow: number;
  private readonly isProduction: boolean;

  constructor(
    private readonly repo: AuthRepository,
    private readonly phoneCrypto: PhoneCryptoService,
    private readonly sessions: SessionService,
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.testCodeMode = config.get<boolean>('AUTH_TEST_CODE_MODE') ?? true;
    this.testCode = config.get<string>('AUTH_TEST_CODE') ?? '123456';
    this.agreementVersion = config.get<string>('AUTH_AGREEMENT_VERSION') ?? '2026-11';
    this.agreementEffectiveAt = config.get<string>('AUTH_AGREEMENT_EFFECTIVE_AT') ?? '2026-11-01';
    this.codeRateLimit = config.get<number>('AUTH_CODE_RATE_LIMIT') ?? 5;
    this.codeRateWindow = config.get<number>('AUTH_CODE_RATE_WINDOW_SECONDS') ?? 60;
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
  }

  getAgreement(): AgreementInfo {
    return {
      version: this.agreementVersion,
      effectiveAt: this.agreementEffectiveAt,
      summary: '知旅服务协议与隐私政策：我们仅在行程规划所需范围内使用你的手机号与出行信息。',
    };
  }

  async acceptAgreement(userId: number, version: string): Promise<AgreementInfo> {
    if (version !== this.agreementVersion) {
      throw new HttpException(
        {
          code: ErrorCode.AgreementNotAccepted,
          message: '协议版本已更新，请刷新后重新确认',
          data: { currentVersion: this.agreementVersion },
        },
        HttpStatus.BAD_REQUEST,
      );
    }
    await this.repo.saveAgreement(userId, version);
    return this.getAgreement();
  }

  async requestCode(phone: string, ip: string): Promise<RequestCodeResult> {
    const phoneHash = this.phoneCrypto.hash(phone);
    await this.enforceRateLimit(`code:${phoneHash}`, ip, this.codeRateLimit);

    if (!this.testCodeMode) {
      // 短信通道尚未接入：明确报错，绝不假装已下发
      throw new HttpException(
        { code: ErrorCode.InternalError, message: '短信通道暂未接入，请联系管理员' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    this.logger.log(`验证码请求（测试码模式） phone=${this.phoneCrypto.mask(phone)}`);
    return this.isProduction ? { sent: true } : { sent: true, debugCode: this.testCode };
  }

  async login(input: LoginInput, ip: string): Promise<LoginResult> {
    const phoneHash = this.phoneCrypto.hash(input.phone);
    await this.enforceRateLimit(`login:${phoneHash}`, ip, 10);

    if (input.agreementVersion !== this.agreementVersion) {
      throw new HttpException(
        {
          code: ErrorCode.AgreementNotAccepted,
          message: '协议版本已更新，请重新阅读并同意',
          data: { currentVersion: this.agreementVersion },
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    this.verifyCodeOrThrow(input.phone, input.code);

    const existing = await this.repo.findByPhoneHash(phoneHash);
    const user = existing ?? (await this.createUser(input.phone, phoneHash));

    this.assertUsable(user);
    if (user.agreement_version !== this.agreementVersion) {
      await this.repo.saveAgreement(user.id, this.agreementVersion);
    }

    const sessionUser = this.toSessionUser(user, input.phone);
    const { token, expiresAt } = await this.sessions.create(sessionUser);
    await this.repo.touchLogin(user.id);

    this.logger.log(
      `登录成功 userId=${user.id} isNew=${existing === null} expiredAt=${expiresAt.toISOString()}`,
    );

    return {
      token,
      expiresIn: this.sessions.sessionTtlSeconds,
      user: sessionUser,
      isNewUser: existing === null,
      pendingDeactivation: this.pendingDeactivation(user),
    };
  }

  async logout(token: string): Promise<void> {
    await this.sessions.destroy(token);
  }

  async getSession(token: string): Promise<SessionInfo> {
    const session = await this.sessions.get(token);
    if (!session) {
      throw new UnauthorizedException({
        code: ErrorCode.Unauthorized,
        message: '登录已失效，请重新登录',
      });
    }
    const remaining = await this.sessions.ttl(token);
    const expiresAt = new Date(Date.now() + Math.max(remaining, 0) * 1000);
    return {
      user: {
        id: session.id,
        nickname: session.nickname,
        phoneMasked: session.phoneMasked,
        status: session.status,
        avatarUrl: session.avatarUrl,
      },
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** 校验验证码；换绑手机号等场景复用同一套规则 */
  public verifyCodeOrThrow(phone: string, code: string): void {
    if (this.testCodeMode) {
      if (code !== this.testCode) {
        throw new HttpException(
          { code: ErrorCode.InvalidCode, message: '验证码错误或已过期' },
          HttpStatus.BAD_REQUEST,
        );
      }
      return;
    }

    // 真实短信模式：校验 verification_code（接入短信后启用）
    throw new HttpException(
      { code: ErrorCode.InvalidCode, message: '验证码校验未配置' },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private async createUser(phone: string, phoneHash: string): Promise<AppUserRow> {
    return this.repo.create({
      phoneCipher: this.phoneCrypto.encrypt(phone),
      phoneHash,
      nickname: `旅行者${Math.floor(1000 + Math.random() * 9000)}`,
      agreementVersion: this.agreementVersion,
    });
  }

  private assertUsable(user: AppUserRow): void {
    if (user.status === 'disabled') {
      throw new ForbiddenException({
        code: ErrorCode.AccountDisabled,
        message: '账号已停用，如有疑问请联系客服',
      });
    }

    if (user.status === 'deactivated') {
      const pending = this.pendingDeactivation(user);
      if (pending) {
        throw new ForbiddenException({
          code: ErrorCode.AccountDeactivating,
          message: '账号注销中，可在到期前撤销',
          data: pending,
        });
      }
      throw new ForbiddenException({
        code: ErrorCode.AccountDisabled,
        message: '账号已注销',
      });
    }
  }

  private pendingDeactivation(user: AppUserRow): PendingDeactivation | null {
    if (user.status !== 'deactivated' || !user.deletion_due_at) return null;
    if (user.deletion_due_at.getTime() <= Date.now()) return null;
    return {
      requestedAt: (user.deletion_requested_at ?? new Date()).toISOString(),
      dueAt: user.deletion_due_at.toISOString(),
    };
  }

  private toSessionUser(user: AppUserRow, phone: string): SessionUser {
    return {
      id: user.id,
      nickname: user.nickname ?? '旅行者',
      phoneMasked: this.phoneCrypto.mask(phone),
      status: user.status,
      avatarUrl: user.avatar_url,
    };
  }

  /** 粗粒度限流：按手机号哈希 + IP，命中 Redis 计数（04 §1.7） */
  private async enforceRateLimit(key: string, ip: string, limit: number): Promise<void> {
    const bucket = `zhilv:rl:${key}`;
    const count = await this.redis.client.incr(bucket);
    if (count === 1) {
      await this.redis.client.expire(bucket, this.codeRateWindow);
    }
    if (count > limit) {
      this.logger.warn(`触发限流 key=${key} ip=${ip} count=${count}`);
      throw new HttpException(
        { code: ErrorCode.RateLimited, message: '操作过于频繁，请稍后再试' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
