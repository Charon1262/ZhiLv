/**
 * 对话式规划（M05）与攻略导入（M06）契约。
 * 两者的输出都收敛成「条件草稿 + 待确认项」，确认后才能生成（BR-15）。
 * 攻略导入 v0.2：语义抽取 + 高德核验，点位分 matched / verified / unverified 三级。
 */

import { z } from 'zod';
import type { Condition, Prefs, Travelers } from './models';

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1, '内容不能为空').max(500, '单条消息最多 500 字'),
});

/**
 * 攻略导入入参：`text`（用户粘贴正文）与 `link`（用户粘贴小红书分享文案/链接）二选一。
 * 链接导入由服务端读取该篇笔记的公开标题与正文后再走同一抽取链路（设计 07）。
 */
export const guideImportSchema = z
  .object({
    sourceType: z.enum(['text', 'link']).default('text'),
    text: z
      .string()
      .trim()
      .min(1, '请粘贴攻略内容')
      .max(20_000, '内容过长，最多 20000 字')
      .optional(),
    link: z.string().trim().min(1, '请粘贴小红书分享链接').max(4_000, '分享文案过长').optional(),
  })
  .superRefine((value, ctx) => {
    const key = value.sourceType === 'link' ? 'link' : 'text';
    if (!value[key]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: key === 'link' ? '请粘贴小红书分享链接' : '请粘贴攻略内容',
      });
    }
  });

/**
 * 确认导入：只收用户勾选的点位与用户自己补齐的条件。
 * 日期、天数、人数、预算全部必填——解析结果不得静默替代用户决定（BR-15 / FR-CHAT-05）。
 */
export const guideConfirmSchema = z.object({
  keys: z.array(z.string().min(1)).min(1, '请至少选择一个点位').max(20, '最多选择 20 个点位'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD'),
  dayCount: z.number().int().min(1, '天数至少 1 天').max(15, '天数最多 15 天'),
  travelers: z.object({
    adults: z.number().int().min(1).max(20),
    children: z.number().int().min(0).max(20).default(0),
    elders: z.number().int().min(0).max(20).default(0),
  }),
  budgetAmount: z.string().regex(/^\d+(\.\d{1,2})?$/, '预算格式不正确'),
  prefs: z
    .object({
      crowd: z.array(z.string()).max(10).default([]),
      interest: z.array(z.string()).max(20).default([]),
      pace: z.array(z.string()).max(5).default([]),
      budget: z.array(z.string()).max(5).default([]),
    })
    .optional(),
});

export type ChatMessageInput = z.infer<typeof chatMessageSchema>;
export type GuideImportInput = z.infer<typeof guideImportSchema>;
export type GuideConfirmInput = z.infer<typeof guideConfirmSchema>;

/** 对话中逐轮累积的条件；字段可缺，缺失项靠追问补齐 */
export interface ConditionDraft {
  destinations: string[];
  startDate: string | null;
  dayCount: number | null;
  travelers: { adults: number; children: number; elders: number } | null;
  budgetAmount: string | null;
  prefs: { crowd: string[]; interest: string[]; pace: string[]; budget: string[] };
}

export type PendingField = 'destinations' | 'startDate' | 'dayCount' | 'travelers' | 'budgetAmount';

export interface ChatTurnResult {
  sessionId: number;
  reply: string;
  parsed: ConditionDraft;
  pendingFields: PendingField[];
  turn: number;
  canConfirm: boolean;
  /** 助手做了哪些推断（如「下周末→2026-12-06」），前端展示供用户纠正 */
  inferred: string[];
  /** 本轮由大模型还是规则解析得出，用于排查；用户不可见 */
  source: 'llm' | 'rule';
}

export interface ChatSessionDetail {
  sessionId: number;
  status: 'active' | 'confirmed' | 'abandoned';
  messages: Array<{ role: 'user' | 'assistant'; text: string; at: string }>;
  parsed: ConditionDraft;
  canConfirm: boolean;
}

export interface ChatConfirmResult {
  condition: Condition;
}

/**
 * 导入点位的三级状态：
 * - matched：内容库已有，直接复用 poi；
 * - verified：高德核验通过、库中没有，确认时入库；
 * - unverified：高德没查到 / 城市不一致 / 类型不可映射 / 高德不可用，可排入但标「未核实」。
 */
export type GuidePlaceStatus = 'matched' | 'verified' | 'unverified';

/** 导入解析出的单个点位 */
export interface GuidePlace {
  /** 本次解析内的稳定标识（e1/e2…），确认时回传 */
  key: string;
  name: string;
  type: 'sight' | 'food' | 'stay';
  /** 原文片段（≤40 字），用于让用户核对；原文本身不落库（BR-16） */
  evidence: string;
  status: GuidePlaceStatus;
  matchedPoiId: number | null;
  cityName: string | null;
  /** 城市是否已开通（未开通的城市不可生成） */
  cityOpened: boolean;
  /** 攻略里明确的第几天，无则为 null */
  dayIndex: number | null;
  /** 攻略内出现顺序，生成时按此排入 */
  orderIndex: number;
  suggestedMinutes: number | null;
  /** 估算人均费用（定点数字符串） */
  estimatedCost: string | null;
  coordinate: { lat: number; lng: number } | null;
}

export type GuideWarningCode =
  'amap_unavailable' | 'city_unrecognized' | 'city_not_opened' | 'day_count_missing' | 'truncated';

export interface GuideWarning {
  code: GuideWarningCode;
  message: string;
}

/**
 * 导入内容的来源信息。
 * text 导入时 `title` / `author` / `noteId` 为 null、`images` 为空数组。
 * 链接导入的 `images` 是**短期签名 URL，仅当次展示**：不落库、不写日志、不可缓存复用。
 */
export interface GuideImportSource {
  type: 'text' | 'link';
  title: string | null;
  author: string | null;
  noteId: string | null;
  images: string[];
}

export interface GuideParseResult {
  id: number;
  charCount: number;
  places: GuidePlace[];
  cities: Array<{ name: string; opened: boolean; poiCount: number }>;
  /** 天数推断结果；source 为空表示没推断出来，需要用户自己选 */
  dayCountGuess: { value: number | null; source: 'text' | 'inferred' | null };
  warnings: GuideWarning[];
  counts: { total: number; usable: number; unverified: number };
  /** 来源信息（链接导入带标题/作者/缩略图）；命名不与 dayCountGuess.source 冲突 */
  importSource: GuideImportSource;
}

export interface GuideConfirmResult {
  condition: Condition;
  accepted: Array<{ key: string; name: string; poiId: number | null; verified: boolean }>;
  dropped: Array<{ key: string; name: string; reason: 'city_not_opened' }>;
}

/** 对话消息（会话详情里的元素） */
export type ChatMessagePayload = ChatSessionDetail['messages'][number];

/** 供服务端内部复用的条件字段组装（确认接口直接复用同一份口径） */
export type GuideConditionInput = {
  travelers: Travelers;
  prefs?: Prefs;
};
