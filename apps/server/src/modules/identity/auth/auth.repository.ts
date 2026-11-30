import { Injectable } from '@nestjs/common';
import { DbService } from '../../../shared/db/db.module';

export interface AppUserRow {
  id: number;
  phone_cipher: string | null;
  nickname: string | null;
  avatar_url: string | null;
  status: 'active' | 'disabled' | 'deactivated';
  agreement_version: string | null;
  deletion_requested_at: Date | null;
  deletion_due_at: Date | null;
  anonymized_at: Date | null;
}

/**
 * 账号数据访问。只做 SQL，不做业务判断；业务规则在 AuthService。
 * 注意：无物理外键，phone_hash 唯一性由 uk_app_user_phone_hash 保证。
 */
@Injectable()
export class AuthRepository {
  constructor(private readonly db: DbService) {}

  async findByPhoneHash(phoneHash: string): Promise<AppUserRow | null> {
    const { rows } = await this.db.query(
      `select id,
              phone_cipher,
              nickname,
              avatar_url,
              status,
              agreement_version,
              deletion_requested_at,
              deletion_due_at,
              anonymized_at
         from app_user
        where phone_hash = $1`,
      [phoneHash],
    );
    return (rows[0] as AppUserRow | undefined) ?? null;
  }

  async create(input: {
    phoneCipher: string;
    phoneHash: string;
    nickname: string;
    agreementVersion: string;
  }): Promise<AppUserRow> {
    const { rows } = await this.db.query(
      `insert into app_user (phone_cipher, phone_hash, nickname, status, agreement_version, agreement_accepted_at)
       values ($1, $2, $3, 'active', $4, now())
       returning id, phone_cipher, nickname, status, agreement_version,
                 deletion_requested_at, deletion_due_at, anonymized_at`,
      [input.phoneCipher, input.phoneHash, input.nickname, input.agreementVersion],
    );
    return rows[0];
  }

  async touchLogin(userId: number): Promise<void> {
    await this.db.query(
      `update app_user set last_login_at = now(), updated_at = now() where id = $1`,
      [userId],
    );
  }

  async saveAgreement(userId: number, version: string): Promise<void> {
    await this.db.query(
      `update app_user
          set agreement_version = $2,
              agreement_accepted_at = now(),
              updated_at = now()
        where id = $1`,
      [userId, version],
    );
  }
}
