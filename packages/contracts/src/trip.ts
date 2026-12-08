/**
 * 生成与行程展示（M07/M08）契约。
 */

import { z } from 'zod';
import type { BudgetBreakdown } from './models';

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
    /** 攻略导入带来的锚点（M06）；表单/对话入口不传 */
    anchorPlaces: z
      .array(
        z.object({
          poiId: z.number().int().positive().nullable(),
          name: z.string().min(1).max(128),
          type: z.enum(['sight', 'food', 'stay']),
          cityCode: z.string().min(1).max(32),
          dayIndex: z.number().int().min(1).max(15).nullable(),
          orderIndex: z.number().int().min(0).max(200),
          suggestedMinutes: z.number().int().min(0).max(600).nullable(),
          estimatedCost: z
            .string()
            .regex(/^\d+(\.\d{1,2})?$/)
            .nullable(),
          verified: z.boolean(),
        }),
      )
      .max(30)
      .optional(),
    /** 攻略导入记录 id，生成成功后由服务端回填关联行程 */
    guideImportId: z.number().int().positive().optional(),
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
  /** 四类目拆分，与 BudgetSummary.breakdown 同口径 */
  breakdown: BudgetBreakdown;
}

export interface TimeConflict {
  detected: boolean;
  nodeIds: number[];
  minutes: number;
}

/* ---------- M07 超预算调整建议（取代自动降档） ---------- */

export type BudgetAdjustType =
  | 'remove_node'
  | 'downgrade_stay'
  | 'downgrade_food'
  | 'change_transport';

/**
 * 一条可勾选的预算调整建议。
 * id 用确定性编码（remove:node:815 / stay:19-27 / food:<dayId>:19-27 / transport:818:地铁），
 * 不落库，应用时按编码重新解析并复核。
 */
export interface BudgetAdjustOption {
  id: string;
  type: BudgetAdjustType;
  title: string;
  detail: string;
  savingAmount: string;
  affectedNodeIds: number[];
  /** 是否影响其他天（BR-13 影响面标注） */
  affectsOtherDays: boolean;
  /** 是否涉及攻略点位 */
  isAnchor: boolean;
}

export const budgetAdjustSchema = z.object({
  actionIds: z
    .array(z.string().min(1).max(64))
    .min(1, '请至少选择一项调整')
    .max(12, '一次最多应用 12 项调整'),
});

export type BudgetAdjustInput = z.infer<typeof budgetAdjustSchema>;

export interface BudgetAdjustResult {
  applied: string[];
  skipped: Array<{ id: string; reason: string }>;
  /** 本次实际节省金额 */
  saving: string;
  validation: ValidationResult;
}

export interface ValidationResult {
  budget: BudgetValidation;
  timeConflict: TimeConflict;
  /** 仅在超支时返回，实时计算，非生成时的快照 */
  budgetOptions?: BudgetAdjustOption[];
  /** 建议默认勾选的动作 */
  recommendedOptionIds?: string[];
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
/* ---------- 时间轴封面（实时取图，不落库不缓存） ---------- */

/**
 * 行程时间轴上「缺自有封面」的节点，按天实时取一张高德图片。
 * 只用于当次渲染：接口返回的 URL 不进数据库、不进 Redis，客户端也只在内存里留一份。
 */
export interface TripCoverItem {
  poiId: number;
  url: string;
}

/** 按天取封面：dayId 是 trip_day.id（不是第几天） */
export const tripCoverQuerySchema = z.object({
  dayId: z.coerce.number().int().positive(),
});

export type TripCoverQuery = z.infer<typeof tripCoverQuerySchema>;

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