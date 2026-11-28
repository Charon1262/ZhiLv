/**
 * 协作（M10）契约。
 * 规则：BR-08 邀请码 ≤6 人（含创建者）、7 天有效、可重置；
 *       BR-10 行程仅参与者可见；BR-18 草稿不可邀请。
 */

import { z } from 'zod';

export const invitationCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4, '邀请码格式不正确')
    .max(16, '邀请码格式不正确'),
});

export const transferOwnerSchema = z.object({
  toUserId: z.number().int().positive(),
});

export type InvitationCodeInput = z.infer<typeof invitationCodeSchema>;
export type TransferOwnerInput = z.infer<typeof transferOwnerSchema>;

export type InvitationInvalidReason = 'not_found' | 'expired' | 'full' | 'draft' | 'revoked';

export interface InvitationPreview {
  valid: boolean;
  reason: InvitationInvalidReason | null;
  memberCount: number;
  maxMembers: number;
  creatorNickname: string;
  expiresAt: string | null;
}

export interface TripMemberInfo {
  userId: number;
  role: 'owner' | 'member';
  nickname: string;
}

export interface InvitationInfo {
  code: string;
  expiresAt: string;
  memberCount: number;
  maxMembers: number;
}

export interface JoinTripResult {
  tripId: number;
  role: 'owner' | 'member';
  trip: {
    title: string;
    startDate: string;
  };
}
