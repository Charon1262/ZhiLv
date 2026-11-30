/**
 * 贴士素材（M16）与外链（M17）后台契约。
 */

import { z } from 'zod';

/* ------------------------------- M16 贴士 ------------------------------- */

export const tipTargetSchema = z.object({
  targetType: z.enum(['destination', 'poi']),
  targetId: z.number().int().positive(),
});

export const tipTriggerSchema = z.object({
  crowdTagId: z.number().int().positive().nullable().optional(),
  timeSlot: z.enum(['any', 'morning', 'noon', 'afternoon', 'evening']),
  poiType: z.enum(['sight', 'food', 'stay']).nullable().optional(),
  priority: z.number().int().min(0).max(100).optional(),
});

export const createTipSchema = z.object({
  title: z.string().trim().min(1).max(128),
  content: z.string().trim().min(1).max(2000),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  status: z.enum(['online', 'offline']).optional(),
  targets: z.array(tipTargetSchema).max(50).optional(),
  triggers: z.array(tipTriggerSchema).max(20).optional(),
});

export const updateTipSchema = z
  .object({
    title: z.string().trim().min(1).max(128).optional(),
    content: z.string().trim().min(1).max(2000).optional(),
    imageUrl: z.string().trim().url().max(500).nullable().optional(),
    status: z.enum(['online', 'offline']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

export const setTipTargetsSchema = z.object({
  targets: z.array(tipTargetSchema).max(50),
});

export const setTipTriggersSchema = z.object({
  triggers: z.array(tipTriggerSchema).max(20),
});

export type TipTargetInput = z.infer<typeof tipTargetSchema>;
export type TipTriggerInput = z.infer<typeof tipTriggerSchema>;
export type CreateTipInput = z.infer<typeof createTipSchema>;
export type UpdateTipInput = z.infer<typeof updateTipSchema>;

export interface AdminTipRow {
  id: number;
  title: string;
  content: string;
  imageUrl: string | null;
  status: string;
  targetCount: number;
  triggerCount: number;
  updatedAt: string;
}

export interface AdminTipDetail extends AdminTipRow {
  targets: Array<{ targetType: string; targetId: number; targetName: string }>;
  triggers: Array<{
    crowdTagId: number | null;
    crowdTagName: string | null;
    timeSlot: string;
    poiType: string | null;
    priority: number;
  }>;
}

/* ------------------------------- M17 外链 ------------------------------- */

export const createLinkSchema = z.object({
  poiId: z.number().int().positive(),
  platform: z.string().trim().min(1).max(32),
  url: z.string().trim().url().max(500),
  linkType: z.enum(['booking', 'info', 'review']).optional(),
});

export const updateLinkSchema = z
  .object({
    platform: z.string().trim().min(1).max(32).optional(),
    url: z.string().trim().url().max(500).optional(),
    linkType: z.enum(['booking', 'info', 'review']).optional(),
    status: z.enum(['valid', 'invalid', 'unknown']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type UpdateLinkInput = z.infer<typeof updateLinkSchema>;

export interface AdminLinkRow {
  id: number;
  poiId: number;
  poiName: string;
  platform: string;
  url: string;
  linkType: string;
  status: string;
  lastCheckedAt: string | null;
}

export interface LinkCheckResult {
  checked: number;
  valid: number;
  invalid: number;
}

export interface LinkStats {
  total: number;
  valid: number;
  invalid: number;
  unknown: number;
}
