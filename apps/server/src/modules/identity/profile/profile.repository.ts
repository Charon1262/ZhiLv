import { Injectable } from '@nestjs/common';
import { DbService } from '../../../shared/db/db.module';

export interface ProfileRow {
  id: number;
  nickname: string | null;
  avatar_url: string | null;
  phone_cipher: string | null;
  status: 'active' | 'disabled' | 'deactivated';
  agreement_version: string | null;
  created_at: Date;
  deletion_requested_at: Date | null;
  deletion_due_at: Date | null;
  anonymized_at: Date | null;
}

export interface PreferenceRow {
  kind: 'pref_tags' | 'traveler_template';
  payload: Record<string, unknown>;
}

@Injectable()
export class ProfileRepository {
  constructor(private readonly db: DbService) {}

  async findById(userId: number): Promise<ProfileRow | null> {
    const { rows } = await this.db.query(
      `select id, nickname, avatar_url, phone_cipher, status, agreement_version,
              created_at, deletion_requested_at, deletion_due_at, anonymized_at
         from app_user
        where id = $1`,
      [userId],
    );
    return (rows[0] as ProfileRow | undefined) ?? null;
  }

  async updateProfile(
    userId: number,
    input: { nickname?: string; avatarUrl?: string | null; hasAvatar: boolean },
  ): Promise<void> {
    await this.db.query(
      `update app_user
          set nickname = coalesce($2, nickname),
              avatar_url = case when $3 then $4 else avatar_url end,
              updated_at = now()
        where id = $1`,
      [userId, input.nickname ?? null, input.hasAvatar, input.avatarUrl ?? null],
    );
  }

  /** 换绑前检查该手机号是否已被其他账号占用 */
  async findPhoneOwner(phoneHash: string, excludeUserId: number): Promise<number | null> {
    const { rows } = await this.db.query(
      `select id from app_user where phone_hash = $1 and id <> $2 limit 1`,
      [phoneHash, excludeUserId],
    );
    return rows.length > 0 ? Number(rows[0].id) : null;
  }

  async updatePhone(userId: number, phoneCipher: string, phoneHash: string): Promise<void> {
    await this.db.query(
      `update app_user set phone_cipher = $2, phone_hash = $3, updated_at = now() where id = $1`,
      [userId, phoneCipher, phoneHash],
    );
  }

  async getPreferences(userId: number): Promise<PreferenceRow[]> {
    const { rows } = await this.db.query(
      `select kind, payload from user_preference where user_id = $1`,
      [userId],
    );
    return rows as PreferenceRow[];
  }

  async upsertPreference(
    userId: number,
    kind: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.db.query(
      `insert into user_preference (user_id, kind, payload, created_at, updated_at)
       values ($1, $2, $3::jsonb, now(), now())
       on conflict (user_id, kind)
       do update set payload = excluded.payload, updated_at = now()`,
      [userId, kind, JSON.stringify(payload)],
    );
  }

  async deletePreferences(userId: number): Promise<void> {
    await this.db.query(`delete from user_preference where user_id = $1`, [userId]);
  }

  async requestDeactivation(userId: number, dueAt: Date): Promise<void> {
    await this.db.query(
      `update app_user
          set status = 'deactivated',
              deletion_requested_at = now(),
              deletion_due_at = $2,
              updated_at = now()
        where id = $1`,
      [userId, dueAt],
    );
  }

  async cancelDeactivation(userId: number): Promise<void> {
    await this.db.query(
      `update app_user
          set status = 'active',
              deletion_requested_at = null,
              deletion_due_at = null,
              updated_at = now()
        where id = $1`,
      [userId],
    );
  }

  /** 冷静期已到期、尚未匿名化的账号（Q10） */
  async findExpiredAccountIds(): Promise<number[]> {
    const { rows } = await this.db.query(
      `select id from app_user
        where status = 'deactivated'
          and anonymized_at is null
          and deletion_due_at is not null
          and deletion_due_at <= now()
        order by id asc`,
    );
    return (rows as Array<{ id: number }>).map((row) => Number(row.id));
  }

  /**
   * 单个账号匿名化：清空手机号双列与资料，行保留以支撑协作行程显示「已注销用户」。
   * 调用方需先处理其名下的行程（BR-20），否则会出现无主的行程。
   */
  async anonymizeAccount(userId: number): Promise<void> {
    await this.db.query(
      `update app_user
          set phone_cipher = null,
              phone_hash = null,
              nickname = '已注销用户',
              avatar_url = null,
              anonymized_at = now(),
              updated_at = now()
        where id = $1`,
      [userId],
    );
  }

  /** 匿名化账号的会话必须全部清除 */
  async findAnonymizedIds(): Promise<number[]> {
    const { rows } = await this.db.query(
      `select id from app_user where anonymized_at is not null`,
    );
    return rows.map((row) => Number(row.id));
  }
}
