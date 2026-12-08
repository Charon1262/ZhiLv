/**
 * 内容库后台（M14）契约。
 */

import { z } from 'zod';
import type { IntroStatus } from './admin-intro';

export const poiFieldSchema = z.enum([
  'name',
  'address',
  'open_hours',
  'suggested_minutes',
  'avg_cost',
  'cover_url',
]);

export const calibrateSchema = z.object({
  /** null 表示撤销人工校准，回退到第三方值 */
  manualValue: z.union([z.string().max(500), z.number(), z.null()]),
  note: z.string().trim().max(200).optional(),
});

export const updatePoiSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    address: z.string().trim().max(200).nullable().optional(),
    openHours: z.string().trim().max(120).nullable().optional(),
    suggestedMinutes: z.number().int().min(0).max(720).nullable().optional(),
    avgCost: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
    coverUrl: z.string().trim().url().max(500).nullable().optional(),
    destinationId: z.number().int().positive().optional(),
    poiType: z.enum(['sight', 'food', 'stay']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

export const createPoiSchema = z.object({
  destinationId: z.number().int().positive(),
  poiType: z.enum(['sight', 'food', 'stay']),
  name: z.string().trim().min(1).max(60),
  address: z.string().trim().max(200).optional(),
  openHours: z.string().trim().max(120).optional(),
  suggestedMinutes: z.number().int().min(0).max(720).optional(),
  avgCost: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
});

export const updateDestinationSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    intro: z.string().trim().max(300).nullable().optional(),
    coverUrl: z.string().trim().url().max(500).nullable().optional(),
    status: z.enum(['open', 'closed']).optional(),
    isHot: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: '没有需要修改的内容' });

export const createDestinationSchema = z.object({
  cityCode: z.string().trim().min(2).max(16),
  name: z.string().trim().min(1).max(40),
  province: z.string().trim().max(32).optional(),
  intro: z.string().trim().max(300).optional(),
});

export const updateTagsSchema = z.object({
  tagIds: z.array(z.number().int().positive()).max(30),
});

export const handleIssueSchema = z.object({
  action: z.enum(['resolve', 'ignore']),
});

export type PoiField = z.infer<typeof poiFieldSchema>;
export type CalibrateInput = z.infer<typeof calibrateSchema>;
export type UpdatePoiInput = z.infer<typeof updatePoiSchema>;
export type CreatePoiInput = z.infer<typeof createPoiSchema>;
export type UpdateDestinationInput = z.infer<typeof updateDestinationSchema>;
export type CreateDestinationInput = z.infer<typeof createDestinationSchema>;

export interface AdminDestinationRow {
  id: number;
  cityCode: string;
  name: string;
  province: string | null;
  status: string;
  isHot: boolean;
  sortOrder: number;
  poiCount: number;
}

export interface AdminPoiRow {
  id: number;
  destinationId: number;
  destinationName: string;
  poiType: string;
  name: string;
  address: string | null;
  openHours: string | null;
  suggestedMinutes: number | null;
  avgCost: string;
  status: string;
  tags: string[];
  calibratedFields: string[];
  openIssues: number;
  lastSyncedAt: string | null;
  /** 已上线的介绍（poi.intro），未上线为 null */
  intro: string | null;
  /** 待审草稿（poi.intro_draft） */
  introDraft: string | null;
  /** 草稿区状态；是否上线只看 intro 是否为空 */
  introStatus: IntroStatus;
}

/** 后台列表按介绍状态筛选：approved 等价于 intro is not null（库里没有 approved 这个取值） */
export const adminIntroFilterSchema = z.enum(['none', 'pending', 'rejected', 'approved']);

export type AdminIntroFilter = z.infer<typeof adminIntroFilterSchema>;

export interface PoiFieldSourceItem {
  field: string;
  sourceValue: string | null;
  manualValue: string | null;
  calibratedBy: number | null;
  calibratedAt: string | null;
}

export interface AdminPoiDetail extends AdminPoiRow {
  coverUrl: string | null;
  extra: Record<string, unknown>;
  sources: PoiFieldSourceItem[];
  links: Array<{ id: number; platform: string; url: string; linkType: string; status: string }>;
  issues: Array<{ id: number; issueType: string; detail: string | null; status: string; detectedAt: string }>;
}

export interface AdminIssueRow {
  id: number;
  poiId: number;
  poiName: string;
  issueType: string;
  detail: string | null;
  status: string;
  detectedAt: string;
}

export interface SyncBatchRow {
  id: number;
  vendor: string;
  startedAt: string;
  finishedAt: string | null;
  totalCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  status: string;
}
