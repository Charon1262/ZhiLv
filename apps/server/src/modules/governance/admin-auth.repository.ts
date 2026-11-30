import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';

export interface AdminRow {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  status: 'active' | 'disabled';
}

@Injectable()
export class AdminAuthRepository {
  constructor(private readonly db: DbService) {}

  async findByUsername(username: string): Promise<AdminRow | null> {
    const { rows } = await this.db.query(
      `select id, username, password_hash, display_name, status
         from admin_user where username = $1`,
      [username],
    );
    return (rows[0] as AdminRow | undefined) ?? null;
  }

  async listRoleCodes(adminId: number): Promise<string[]> {
    const { rows } = await this.db.query(
      `select r.code from admin_user_role ur join admin_role r on r.id = ur.role_id
        where ur.admin_user_id = $1 order by r.code`,
      [adminId],
    );
    return (rows as Array<{ code: string }>).map((row) => row.code);
  }

  async listPermissionCodes(adminId: number): Promise<string[]> {
    const { rows } = await this.db.query(
      `select distinct p.code
         from admin_user_role ur
         join role_permission rp on rp.role_id = ur.role_id
         join admin_permission p on p.id = rp.permission_id
        where ur.admin_user_id = $1
        order by p.code`,
      [adminId],
    );
    return (rows as Array<{ code: string }>).map((row) => row.code);
  }

  async touchLogin(adminId: number): Promise<void> {
    await this.db.query(`update admin_user set last_login_at = now() where id = $1`, [adminId]);
  }

  async overviewCounts(): Promise<{ users: number; trips: number; pois: number; openIssues: number }> {
    const { rows } = await this.db.query(
      `select
         (select count(*) from app_user)::int as users,
         (select count(*) from trip where status <> 'deleted')::int as trips,
         (select count(*) from poi where status = 'visible')::int as pois,
         (select count(*) from content_issue where status = 'open')::int as open_issues`,
    );
    const row = rows[0] as { users: number; trips: number; pois: number; open_issues: number };
    return {
      users: Number(row.users),
      trips: Number(row.trips),
      pois: Number(row.pois),
      openIssues: Number(row.open_issues),
    };
  }
}