/**
 * 对话式规划（M05）与攻略导入（M06）契约。
 * 两者的输出都收敛成「条件草稿 + 待确认项」，确认后才能生成（BR-15）。
 */

import { z } from 'zod';
import type { Condition } from './models';

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1, '内容不能为空').max(500, '单条消息最多 500 字'),
});

export const guideImportSchema = z.object({
  text: z.string().trim().min(1, '请粘贴攻略内容').max(20_000, '内容过长，最多 20000 字'),
  sourceType: z.enum(['text', 'link']).default('text'),
});

export const guideConfirmSchema = z.object({
  /** 用户勾选保留的点位；缺省表示全部保留 */
  poiIds: z.array(z.number().int().positive()).max(50).optional(),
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

/** 导入解析出的单个点位 */
export interface ExtractedPlace {
  name: string;
  sourceSnippet: string;
  matchedPoiId: number | null;
  suggestedMinutes: number | null;
  pending: boolean;
}

export interface GuideParseResult {
  id: number;
  charCount: number;
  extracted: ExtractedPlace[];
  cityGuess: string[];
  dayCountGuess: number | null;
}

export interface GuideConfirmResult {
  condition: Condition;
  accepted: ExtractedPlace[];
}
/** 对话消息（会话详情里的元素） */
export type ChatMessagePayload = ChatSessionDetail['messages'][number];