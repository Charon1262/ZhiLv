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

/**
 * 一键补全高德地点页外链。
 * 只补可确定性推导的链接（高德 POI 详情页），不生成任何猜测出来的 URL：
 * 错链比没链更糟，用户点进去会落到错误页面。
 */
export const fillLinksSchema = z.object({
  /** 单次处理点位数，默认 20、最多 50（每条要调一次高德，个人 Key 有 QPS 限制） */
  limit: z.number().int().min(1).max(50).optional(),
});

export type FillLinksInput = z.infer<typeof fillLinksSchema>;

export interface LinkFillResult {
  /** 本轮扫描到的「缺高德外链」点位数 */
  scanned: number;
  /** 新写入的外链数 */
  added: number;
  /** 新增链接中 HEAD 检测通过的条数 */
  valid: number;
  /** 新增链接中检测失败的条数（仍保留，状态标 invalid 供人工处理） */
  invalid: number;
  /** 高德里查不到的节点 */
  missed: Array<{ id: number; name: string }>;
  /** 高德未配置 / 被限流时提前终止的原因 */
  aborted: string | null;
}
