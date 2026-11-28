/**
 * 领域枚举。
 * 取值必须与 docs/design/03.数据库设计.md 中对应列的 CHECK 约束一致，
 * 修改时两边同步（这是接口与数据库之间最容易漂移的地方）。
 */

export const TripStatus = {
  Draft: 'draft',
  Confirmed: 'confirmed',
  Archived: 'archived',
  Deleted: 'deleted',
} as const;
export type TripStatus = (typeof TripStatus)[keyof typeof TripStatus];

export const InputSource = {
  Form: 'form',
  Chat: 'chat',
  Import: 'import',
} as const;
export type InputSource = (typeof InputSource)[keyof typeof InputSource];

export const NodeType = {
  Sight: 'sight',
  Food: 'food',
  Stay: 'stay',
  Transport: 'transport',
} as const;
export type NodeType = (typeof NodeType)[keyof typeof NodeType];

export const TimeConfidence = {
  Verified: 'verified',
  Estimate: 'estimate',
} as const;
export type TimeConfidence = (typeof TimeConfidence)[keyof typeof TimeConfidence];

export const NodeSource = {
  System: 'system',
  Guide: 'guide',
  Manual: 'manual',
  Favorite: 'favorite',
} as const;
export type NodeSource = (typeof NodeSource)[keyof typeof NodeSource];

export const MemberRole = {
  Owner: 'owner',
  Member: 'member',
} as const;
export type MemberRole = (typeof MemberRole)[keyof typeof MemberRole];

export const ProposalStatus = {
  Pending: 'pending',
  Applied: 'applied',
  Rejected: 'rejected',
  Expired: 'expired',
} as const;
export type ProposalStatus = (typeof ProposalStatus)[keyof typeof ProposalStatus];

export const PoiType = {
  Sight: 'sight',
  Food: 'food',
  Stay: 'stay',
} as const;
export type PoiType = (typeof PoiType)[keyof typeof PoiType];

export const TagDomain = {
  Crowd: 'crowd',
  Interest: 'interest',
  Pace: 'pace',
  Budget: 'budget',
} as const;
export type TagDomain = (typeof TagDomain)[keyof typeof TagDomain];

export const FavoriteTarget = {
  Poi: 'poi',
  Trip: 'trip',
} as const;
export type FavoriteTarget = (typeof FavoriteTarget)[keyof typeof FavoriteTarget];

export const TransportMode = {
  Walk: 'walk',
  Metro: 'metro',
  Taxi: 'taxi',
  Train: 'train',
  Flight: 'flight',
} as const;
export type TransportMode = (typeof TransportMode)[keyof typeof TransportMode];
