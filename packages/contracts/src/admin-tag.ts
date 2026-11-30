/**
 * 标签与推荐理由（M15）后台契约。
 */

import { z } from 'zod';
import type { TagDomain } from './enums';

export const tagDomainSchema = z.enum(['crowd', 'interest', 'pace', 'budget']);

export const createTagSchema = z.object({
  domain: tagDomainSchema,
  name: z.string().trim().min(1).max(16),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const updateTagSchema = z
  .object({
    name: z.string().trim().min(1).max(16).optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    status: z.enum(['active', 'hidden']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

/** combo 是「域 → 标签名」的组合，至少一个域 */
export const reasonComboSchema = z
  .object({
    crowd: z.array(z.string().trim().min(1).max(16)).max(5).optional(),
    interest: z.array(z.string().trim().min(1).max(16)).max(5).optional(),
    pace: z.array(z.string().trim().min(1).max(16)).max(5).optional(),
    budget: z.array(z.string().trim().min(1).max(16)).max(5).optional(),
  })
  .refine((value) => Object.values(value).some((list) => (list?.length ?? 0) > 0), {
    message: '至少选择一组标签',
  });

export const createReasonRuleSchema = z.object({
  combo: reasonComboSchema,
  reasonText: z.string().trim().min(1).max(64),
  priority: z.number().int().min(0).max(100).optional(),
  status: z.enum(['active', 'hidden']).optional(),
});

export const updateReasonRuleSchema = z
  .object({
    combo: reasonComboSchema.optional(),
    reasonText: z.string().trim().min(1).max(64).optional(),
    priority: z.number().int().min(0).max(100).optional(),
    status: z.enum(['active', 'hidden']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

export type CreateTagInput = z.infer<typeof createTagSchema>;
export type UpdateTagInput = z.infer<typeof updateTagSchema>;
export type ReasonCombo = z.infer<typeof reasonComboSchema>;
export type CreateReasonRuleInput = z.infer<typeof createReasonRuleSchema>;
export type UpdateReasonRuleInput = z.infer<typeof updateReasonRuleSchema>;

export interface AdminTagRow {
  id: number;
  domain: TagDomain;
  name: string;
  sortOrder: number;
  status: string;
  /** 被多少个内容引用 */
  usageCount: number;
}

export interface AdminReasonRuleRow {
  id: number;
  combo: ReasonCombo;
  reasonText: string;
  priority: number;
  status: string;
}
