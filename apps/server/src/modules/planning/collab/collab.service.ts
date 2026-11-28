import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { ErrorCode } from '@zhilv/contracts';
import type {
  InvitationInfo,
  InvitationPreview,
  JoinTripResult,
  TripMemberInfo,
} from '@zhilv/contracts';
import { CollabRepository } from './collab.repository';
import { TripRepository } from '../trip.repository';
import { TripEditRepository } from '../trip-edit.repository';

/** BR-08：一次行程最多 6 人（含创建者），邀请码 7 天有效 */
const MAX_MEMBERS = 6;
const INVITATION_TTL_DAYS = 7;
/** 去掉易混淆字符（0/O、1/I） */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class CollabService {
  private readonly logger = new Logger(CollabService.name);

  constructor(
    private readonly repo: CollabRepository,
    private readonly trips: TripRepository,
    private readonly editRepo: TripEditRepository,
  ) {}

  async listMembers(tripId: number, userId: number): Promise<TripMemberInfo[]> {
    await this.requireVisible(tripId, userId);
    return this.trips.listMembers(tripId);
  }

  /** 生成或重置邀请码：仅创建者，且行程必须是已确认状态（BR-18） */
  async createInvitation(tripId: number, userId: number): Promise<InvitationInfo> {
    const { trip } = await this.requireOwner(tripId, userId);
    if (trip.status !== 'confirmed') {
      throw new ConflictException({
        code: ErrorCode.InvitationInvalid,
        message: '草稿或已归档的行程不能邀请同行人',
      });
    }

    const memberCount = await this.repo.countMembers(tripId);
    if (memberCount >= MAX_MEMBERS) {
      throw new ConflictException({
        code: ErrorCode.InvitationInvalid,
        message: `行程人数已满（最多 ${MAX_MEMBERS} 人）`,
      });
    }

    // 重置：旧的置为 revoked，保证同一行程只有一个有效码
    await this.repo.revokeActiveInvitations(tripId);
    const code = await this.uniqueCode();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
    const row = await this.repo.createInvitation({
      tripId,
      code,
      createdBy: userId,
      maxMembers: MAX_MEMBERS,
      expiresAt,
    });

    this.logger.log(`生成邀请码 tripId=${tripId} code=${code}`);
    return {
      code: row.code,
      expiresAt: row.expires_at.toISOString(),
      memberCount,
      maxMembers: MAX_MEMBERS,
    };
  }

  /** 当前有效邀请码（创建者查看用） */
  async getInvitation(tripId: number, userId: number): Promise<InvitationInfo | null> {
    await this.requireOwner(tripId, userId);
    const row = await this.repo.findActiveInvitationOfTrip(tripId);
    if (!row) return null;
    return {
      code: row.code,
      expiresAt: row.expires_at.toISOString(),
      memberCount: await this.repo.countMembers(tripId),
      maxMembers: row.max_members,
    };
  }

  /**
   * 邀请码预览：只返回有效性、人数与创建者昵称，
   * 不返回行程标题/日期/城市（API-03 已确认，避免转发后泄露行程内容）。
   */
  async preview(code: string): Promise<InvitationPreview> {
    const invitation = await this.repo.findActiveInvitationByCode(code);
    if (!invitation) {
      return {
        valid: false,
        reason: 'not_found',
        memberCount: 0,
        maxMembers: MAX_MEMBERS,
        creatorNickname: '',
        expiresAt: null,
      };
    }

    const trip = await this.repo.findTripBrief(invitation.trip_id);
    const memberCount = await this.repo.countMembers(invitation.trip_id);
    const creatorNickname = await this.repo.findNickname(invitation.created_by);
    const expiresAt = invitation.expires_at.toISOString();

    if (!trip) {
      return { valid: false, reason: 'not_found', memberCount, maxMembers: invitation.max_members, creatorNickname, expiresAt };
    }
    if (trip.status === 'draft') {
      return { valid: false, reason: 'draft', memberCount, maxMembers: invitation.max_members, creatorNickname, expiresAt };
    }
    if (invitation.expires_at.getTime() <= Date.now()) {
      return { valid: false, reason: 'expired', memberCount, maxMembers: invitation.max_members, creatorNickname, expiresAt };
    }
    if (memberCount >= invitation.max_members) {
      return { valid: false, reason: 'full', memberCount, maxMembers: invitation.max_members, creatorNickname, expiresAt };
    }

    return {
      valid: true,
      reason: null,
      memberCount,
      maxMembers: invitation.max_members,
      creatorNickname,
      expiresAt,
    };
  }

  /** 接受邀请：校验顺序 存在 → 未过期 → 非草稿 → 人数未满；已是成员时幂等返回 */
  async accept(code: string, userId: number): Promise<JoinTripResult> {
    const invitation = await this.repo.findActiveInvitationByCode(code);
    if (!invitation) {
      throw new NotFoundException({ code: ErrorCode.InvitationInvalid, message: '邀请码无效或已失效' });
    }

    const trip = await this.repo.findTripBrief(invitation.trip_id);
    if (!trip) {
      throw new NotFoundException({ code: ErrorCode.InvitationInvalid, message: '邀请码无效或已失效' });
    }

    const already = (await this.repo.isMember(trip.id, userId)) || Number(trip.owner_id) === userId;
    if (already) {
      return this.joinResult(trip.id, trip.title, trip.start_date, Number(trip.owner_id) === userId ? 'owner' : 'member');
    }

    if (trip.status === 'draft') {
      throw new ConflictException({
        code: ErrorCode.InvitationInvalid,
        message: '行程还未保存为正式行程，暂时不能加入',
      });
    }
    if (invitation.expires_at.getTime() <= Date.now()) {
      throw new ConflictException({ code: ErrorCode.InvitationInvalid, message: '邀请码已过期' });
    }

    const memberCount = await this.repo.countMembers(trip.id);
    if (memberCount >= invitation.max_members) {
      throw new ConflictException({
        code: ErrorCode.InvitationInvalid,
        message: `行程人数已满（最多 ${invitation.max_members} 人）`,
      });
    }

    await this.repo.addMember(trip.id, userId);
    await this.editRepo.insertChangeLog({
      tripId: trip.id,
      actorId: userId,
      actorRole: 'member',
      changeType: 'member_change',
      after: { joined: userId },
    });

    this.logger.log(`用户 ${userId} 加入行程 ${trip.id}`);
    return this.joinResult(trip.id, trip.title, trip.start_date, 'member');
  }

  /** 移除成员：仅创建者，且不能移除自己 */
  async removeMember(tripId: number, targetUserId: number, userId: number): Promise<void> {
    const { trip } = await this.requireOwner(tripId, userId);
    if (Number(trip.owner_id) === targetUserId) {
      throw new ForbiddenException({ code: ErrorCode.Forbidden, message: '不能移除创建者' });
    }

    const ok = await this.repo.removeMember(tripId, targetUserId);
    if (!ok) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '该成员不在行程中' });
    }

    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: 'owner',
      changeType: 'member_change',
      after: { removed: targetUserId },
    });
  }

  /** 转交归属（BR-20）：新创建者必须是当前成员 */
  async transferOwner(tripId: number, toUserId: number, userId: number): Promise<void> {
    const { trip } = await this.requireOwner(tripId, userId);
    if (toUserId === userId) {
      throw new BadRequestException({ code: ErrorCode.Conflict, message: '不能转交给自己' });
    }

    const isMember = await this.repo.isMember(tripId, toUserId);
    if (!isMember) {
      throw new BadRequestException({
        code: ErrorCode.NotFound,
        message: '只能转交给行程内的成员',
      });
    }

    await this.repo.transferOwner(tripId, toUserId, Number(trip.owner_id));
    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: 'owner',
      changeType: 'owner_transfer',
      before: { ownerId: Number(trip.owner_id) },
      after: { ownerId: toUserId },
    });
    this.logger.log(`行程归属转交 tripId=${tripId} → userId=${toUserId}`);
  }

  private joinResult(
    tripId: number,
    title: string,
    startDate: string,
    role: 'owner' | 'member',
  ): JoinTripResult {
    return { tripId, role, trip: { title, startDate } };
  }

  private async uniqueCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      const existing = await this.repo.findActiveInvitationByCode(code);
      if (!existing) return code;
    }
    throw new ConflictException({ code: ErrorCode.Conflict, message: '邀请码生成失败，请重试' });
  }

  private async requireVisible(tripId: number, userId: number) {
    const trip = await this.repo.findTripBrief(tripId);
    if (!trip) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    const visible = await this.trips.isVisibleTo(tripId, userId);
    if (!visible) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    return { trip };
  }

  private async requireOwner(tripId: number, userId: number) {
    const { trip } = await this.requireVisible(tripId, userId);
    if (Number(trip.owner_id) !== userId) {
      throw new ForbiddenException({
        code: ErrorCode.Forbidden,
        message: '仅创建者可以邀请、移除成员或转交行程',
      });
    }
    return { trip };
  }
}
