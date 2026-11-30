import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  DeactivationInfo,
  Preferences,
  PreferencesInput,
  Profile,
  RebindPhoneResult,
  UpdateProfileInput,
} from '@zhilv/contracts';
import { ProfileRepository, type ProfileRow } from './profile.repository';
import { AvatarService } from './avatar.service';
import { PhoneCryptoService } from '../../../shared/crypto/phone-crypto.module';
import { SessionService } from '../../../shared/auth/session.service';
import { AuthService } from '../auth/auth.service';
import { TripService } from '../../planning/trip.service';

/** 注销冷静期：7 天（Q10 已确认） */
const DEACTIVATION_COOLING_DAYS = 7;

/**
 * M02 个人中心。
 * 规则来源：FR-USER-01/02/03，BR-20（无主行程归档由后续 M08 处理），Q10（7 天冷静期）。
 */
@Injectable()
export class ProfileService {
  private readonly logger = new Logger(ProfileService.name);

  constructor(
    private readonly repo: ProfileRepository,
    private readonly phoneCrypto: PhoneCryptoService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly trips: TripService,
    private readonly avatars: AvatarService,
  ) {}

  async getProfile(userId: number): Promise<Profile> {
    const row = await this.mustFind(userId);
    return this.toProfile(row);
  }

  async updateProfile(userId: number, input: UpdateProfileInput): Promise<Profile> {
    // 置空头像时要顺手删掉文件，否则对象存储里会一直留着
    const before = await this.repo.findById(userId);
    const hasAvatar = Object.prototype.hasOwnProperty.call(input, 'avatarUrl');
    await this.repo.updateProfile(userId, {
      nickname: input.nickname,
      avatarUrl: input.avatarUrl ?? null,
      hasAvatar,
    });
    if (hasAvatar && !input.avatarUrl) {
      await this.avatars.remove(before?.avatar_url);
    }
    if (input.nickname) {
      await this.sessions.updateUserByUserId(userId, { nickname: input.nickname });
    }
    return this.getProfile(userId);
  }

  async rebindPhone(userId: number, phone: string, code: string): Promise<RebindPhoneResult> {
    const row = await this.mustFind(userId);
    if (row.status !== 'active') {
      throw new BadRequestException({
        code: ErrorCode.AccountDeactivating,
        message: '当前账号状态不支持换绑手机号',
      });
    }

    this.auth.verifyCodeOrThrow(phone, code);

    const phoneHash = this.phoneCrypto.hash(phone);
    const owner = await this.repo.findPhoneOwner(phoneHash, userId);
    if (owner !== null) {
      throw new ConflictException({
        code: ErrorCode.Conflict,
        message: '该手机号已被其他账号使用',
      });
    }

    await this.repo.updatePhone(userId, this.phoneCrypto.encrypt(phone), phoneHash);
    const phoneMasked = this.phoneCrypto.mask(phone);
    await this.sessions.updateUserByUserId(userId, { phoneMasked });
    this.logger.log(`换绑手机号成功 userId=${userId}`);
    return { phoneMasked };
  }

  async getPreferences(userId: number): Promise<Preferences> {
    const rows = await this.repo.getPreferences(userId);
    const tags = rows.find((row) => row.kind === 'pref_tags')?.payload;
    const template = rows.find((row) => row.kind === 'traveler_template')?.payload;

    return {
      prefTags: {
        crowd: (tags?.crowd as string[]) ?? [],
        interest: (tags?.interest as string[]) ?? [],
        pace: (tags?.pace as string[]) ?? [],
        budget: (tags?.budget as string[]) ?? [],
      },
      travelerTemplate: {
        adults: (template?.adults as number) ?? 2,
        children: (template?.children as number) ?? 0,
        elders: (template?.elders as number) ?? 0,
        relation: template?.relation as string | undefined,
      },
    };
  }

  /** 整份替换：先清空再写两条，避免残留旧域数据 */
  async savePreferences(userId: number, input: PreferencesInput): Promise<Preferences> {
    await this.repo.deletePreferences(userId);
    await this.repo.upsertPreference(userId, 'pref_tags', { ...input.prefTags });
    await this.repo.upsertPreference(userId, 'traveler_template', { ...input.travelerTemplate });
    return this.getPreferences(userId);
  }

  async deactivate(userId: number, currentToken: string): Promise<DeactivationInfo> {
    const row = await this.mustFind(userId);
    if (row.status === 'deactivated') {
      throw new BadRequestException({
        code: ErrorCode.AccountDeactivating,
        message: '账号已在注销冷静期中',
        data: this.deactivationInfo(row),
      });
    }

    const dueAt = new Date(Date.now() + DEACTIVATION_COOLING_DAYS * 24 * 60 * 60 * 1000);
    await this.repo.requestDeactivation(userId, dueAt);
    // 其它设备立即下线，当前会话保留以便撤销（守卫只放行撤销接口）
    await this.sessions.destroyAllForUser(userId, currentToken);
    await this.sessions.updateUser(currentToken, { status: 'deactivated' });

    this.logger.warn(`账号申请注销 userId=${userId} 到期=${dueAt.toISOString()}`);
    return {
      requestedAt: new Date().toISOString(),
      dueAt: dueAt.toISOString(),
    };
  }

  async cancelDeactivate(userId: number, currentToken: string): Promise<Profile> {
    const row = await this.mustFind(userId);
    if (row.status !== 'deactivated' || row.anonymized_at) {
      throw new BadRequestException({
        code: ErrorCode.Conflict,
        message: '账号不在注销冷静期中',
      });
    }
    await this.repo.cancelDeactivation(userId);
    await this.sessions.updateUser(currentToken, { status: 'active' });
    this.logger.log(`账号撤销注销 userId=${userId}`);
    return this.getProfile(userId);
  }

  /**
   * 由 worker 定时调用：清理到期的注销账号。
   * 顺序很重要——先处理名下行程（BR-20），再匿名化，否则 owner_id 会指向已注销账号。
   */
  async cleanupExpiredAccounts(): Promise<{
    anonymized: number;
    transferred: number;
    archived: number;
  }> {
    const ids = await this.repo.findExpiredAccountIds();
    let transferred = 0;
    let archived = 0;

    for (const userId of ids) {
      const released = await this.trips.releaseOwnedTrips(userId);
      transferred += released.transferred;
      archived += released.archived;

      await this.repo.anonymizeAccount(userId);
      await this.sessions.destroyAllForUser(userId);
    }

    if (ids.length > 0) {
      this.logger.warn(
        `注销清理完成：匿名化 ${ids.length} 个，转交 ${transferred} 个行程，归档 ${archived} 个行程`,
      );
    }
    return { anonymized: ids.length, transferred, archived };
  }

  private async mustFind(userId: number): Promise<ProfileRow> {
    const row = await this.repo.findById(userId);
    if (!row) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '账号不存在' });
    }
    return row;
  }

  private toProfile(row: ProfileRow): Profile {
    const phone = row.phone_cipher ? this.phoneCrypto.decrypt(row.phone_cipher) : null;
    return {
      id: row.id,
      nickname: row.nickname ?? '旅行者',
      avatarUrl: row.avatar_url,
      phoneMasked: phone ? this.phoneCrypto.mask(phone) : '',
      status: row.status,
      agreementVersion: row.agreement_version,
      createdAt: row.created_at.toISOString(),
      deactivation: this.deactivationInfo(row),
    };
  }

  private deactivationInfo(row: ProfileRow): DeactivationInfo | null {
    if (row.status !== 'deactivated' || !row.deletion_due_at) return null;
    return {
      requestedAt: (row.deletion_requested_at ?? new Date()).toISOString(),
      dueAt: row.deletion_due_at.toISOString(),
    };
  }
}
