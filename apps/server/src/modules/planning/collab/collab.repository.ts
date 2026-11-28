import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../../shared/db/db.module';

export interface InvitationRow {
  id: number;
  trip_id: number;
  code: string;
  created_by: number;
  max_members: number;
  used_count: number;
  expires_at: Date;
  status: 'active' | 'expired' | 'revoked';
}

export interface TripBriefRow {
  id: number;
  owner_id: number;
  title: string;
  status: string;
  start_date: string;
}

@Injectable()
export class CollabRepository {
  constructor(private readonly db: DbService) {}

  async findActiveInvitationByCode(code: string): Promise<InvitationRow | null> {
    const { rows } = await this.db.query(
      `select id, trip_id, code, created_by, max_members, used_count, expires_at, status
         from trip_invitation where code = $1 and status = 'active'`,
      [code],
    );
    return (rows[0] as InvitationRow | undefined) ?? null;
  }

  async findTripBrief(tripId: number): Promise<TripBriefRow | null> {
    const { rows } = await this.db.query(
      `select id, owner_id, title, status, start_date from trip where id = $1 and status <> 'deleted'`,
      [tripId],
    );
    return (rows[0] as TripBriefRow | undefined) ?? null;
  }

  /** 成员数（含创建者） */
  async countMembers(tripId: number): Promise<number> {
    const { rows } = await this.db.query(
      `select
         (select count(*) from trip_member where trip_id = $1 and removed_at is null)::int
         + 1 as total`,
      [tripId],
    );
    return Number((rows[0] as { total: number }).total ?? 1);
  }

  async findNickname(userId: number): Promise<string> {
    const { rows } = await this.db.query(`select nickname from app_user where id = $1`, [userId]);
    return (rows[0] as { nickname: string } | undefined)?.nickname ?? '旅行者';
  }

  async revokeActiveInvitations(tripId: number): Promise<void> {
    await this.db.query(
      `update trip_invitation set status = 'revoked' where trip_id = $1 and status = 'active'`,
      [tripId],
    );
  }

  async createInvitation(input: {
    tripId: number;
    code: string;
    createdBy: number;
    maxMembers: number;
    expiresAt: Date;
  }): Promise<InvitationRow> {
    const { rows } = await this.db.query(
      `insert into trip_invitation (trip_id, code, created_by, max_members, expires_at, status)
       values ($1, $2, $3, $4, $5, 'active')
       returning id, trip_id, code, created_by, max_members, used_count, expires_at, status`,
      [input.tripId, input.code, input.createdBy, input.maxMembers, input.expiresAt],
    );
    return rows[0] as InvitationRow;
  }

  async findActiveInvitationOfTrip(tripId: number): Promise<InvitationRow | null> {
    const { rows } = await this.db.query(
      `select id, trip_id, code, created_by, max_members, used_count, expires_at, status
         from trip_invitation
        where trip_id = $1 and status = 'active'
        order by id desc limit 1`,
      [tripId],
    );
    return (rows[0] as InvitationRow | undefined) ?? null;
  }

  /** 重新加入时把 removed_at 清空，而不是插重复行（唯一索引 trip_id+user_id） */
  async addMember(tripId: number, userId: number): Promise<void> {
    await this.db.query(
      `insert into trip_member (trip_id, user_id, role, joined_at, removed_at)
       values ($1, $2, 'member', now(), null)
       on conflict (trip_id, user_id)
       do update set removed_at = null, role = 'member', joined_at = now()`,
      [tripId, userId],
    );
  }

  async removeMember(tripId: number, userId: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update trip_member set removed_at = now()
        where trip_id = $1 and user_id = $2 and removed_at is null`,
      [tripId, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async isMember(tripId: number, userId: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `select 1 from trip_member where trip_id = $1 and user_id = $2 and removed_at is null limit 1`,
      [tripId, userId],
    );
    return rows.length > 0;
  }

  /** 转交归属：改 owner_id，把新 owner 从成员表移除，把原 owner 落成成员 */
  async transferOwner(tripId: number, newOwnerId: number, oldOwnerId: number): Promise<void> {
    await this.db.withTransaction(async (client: PoolClient) => {
      await client.query(`update trip set owner_id = $2, updated_at = now() where id = $1`, [
        tripId,
        newOwnerId,
      ]);
      await client.query(`delete from trip_member where trip_id = $1 and user_id = $2`, [
        tripId,
        newOwnerId,
      ]);
      await client.query(
        `insert into trip_member (trip_id, user_id, role, joined_at, removed_at)
         values ($1, $2, 'member', now(), null)
         on conflict (trip_id, user_id)
         do update set removed_at = null, role = 'member', joined_at = now()`,
        [tripId, oldOwnerId],
      );
    });
  }
}
