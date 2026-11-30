/**
 * 生成与行程展示（M07/M08）契约。
 */

import { z } from 'zod';

export const conditionSchema = z
  .object({
    destinations: z.array(z.string().min(1)).min(1, '至少选择一个目的地').max(5),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD'),
    dayCount: z.number().int().min(1).max(15),
    travelers: z.object({
      adults: z.number().int().min(1).max(20),
      children: z.number().int().min(0).max(20).default(0),
      elders: z.number().int().min(0).max(20).default(0),
      relation: z.string().max(20).optional(),
    }),
    budgetAmount: z.string().regex(/^\d+(\.\d{1,2})?$/, '预算格式不正确'),
    budgetEstimated: z.boolean().optional(),
    prefs: z
      .object({
        crowd: z.array(z.string()).max(10).default([]),
        interest: z.array(z.string()).max(20).default([]),
        pace: z.array(z.string()).max(5).default([]),
        budget: z.array(z.string()).max(5).default([]),
      })
      .optional(),
    mustVisit: z.array(z.number().int()).max(20).optional(),
  })
  .refine((value) => value.dayCount >= value.destinations.length, {
    message: '天数不能少于目的地数量',
  });

export const generateTripSchema = z.object({
  source: z.enum(['form', 'chat', 'import']).default('form'),
  condition: conditionSchema,
});

export type GenerateTripInput = z.infer<typeof generateTripSchema>;

export interface GenerateAccepted {
  taskId: number;
  status: 'running';
  estimatedSeconds: number;
}

/** 生成结果摘要，供任务完成后跳转 */
export interface GenerateTaskResult {
  tripId: number;
}
/** 行程列表项（M08 列表页） */
export interface TripListEntry {
  id: number;
  title: string;
  status: string;
  startDate: string;
  endDate: string;
  dayCount: number;
  cities: string | null;
  spentAmount: string;
  budgetAmount: string;
}
/* ---------- M08 编辑 ---------- */

export const updateTripSchema = z
  .object({
    title: z.string().trim().min(1, '标题不能为空').max(60, '标题最多 60 个字').optional(),
  })
  .refine((value) => value.title !== undefined, { message: '没有需要修改的内容' });

export const updateNodeSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, '时间格式应为 HH:mm')
    .optional(),
  durationMinutes: z.number().int().min(0).max(720).optional(),
  costAmount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, '金额格式不正确')
    .optional(),
  allowOverBudget: z.boolean().default(false),
});

export const replaceNodeSchema = z.object({
  poiId: z.number().int().positive(),
  allowOverBudget: z.boolean().default(false),
});

export type UpdateTripInput = z.infer<typeof updateTripSchema>;
export type UpdateNodeInput = z.infer<typeof updateNodeSchema>;
export type ReplaceNodeInput = z.infer<typeof replaceNodeSchema>;

export interface NodeCandidate {
  poiId: number;
  name: string;
  poiType: string;
  suggestedMinutes: number;
  avgCost: string;
  /** 替换后预算差额（正数表示更贵） */
  budgetDelta: string;
}

export interface BudgetValidation {
  over: boolean;
  overAmount: string;
  requiresConcession: boolean;
  spent: string;
  budget: string;
}

export interface TimeConflict {
  detected: boolean;
  nodeIds: number[];
  minutes: number;
}

export interface ValidationResult {
  budget: BudgetValidation;
  timeConflict: TimeConflict;
}

export interface TripChangeEntry {
  id: number;
  changeType: string;
  actorId: number;
  actorRole: string;
  source: string;
  targetNodeId: number | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}
/** 最近删除的行程（可恢复期内） */
export interface DeletedTripEntry {
  id: number;
  title: string;
  startDate: string;
  dayCount: number;
  deletedAt: string;
  /** 距离彻底清除还剩几天 */
  daysLeft: number;
}