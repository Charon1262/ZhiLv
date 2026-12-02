import { Injectable, Logger } from '@nestjs/common';
import type { ConditionDraft } from '@zhilv/contracts';
import { DeepseekClient } from '../../../shared/llm/deepseek.client';
import {
  computePending,
  PENDING_ORDER,
  PENDING_QUESTION,
  RuleBasedConditionParser,
} from '../../../shared/nlp/condition-parser';

export interface AssistantInput {
  text: string;
  draft: ConditionDraft;
  cities: string[];
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface AssistantOutput {
  patch: Partial<ConditionDraft>;
  reply: string;
  /** 模型做了哪些推断，用于在前端展示「我按 X 理解」，方便用户纠正 */
  inferred: string[];
  /** 实际走的路径，便于排查与埋点 */
  source: 'llm' | 'rule';
}

/** 模型只负责理解，不允许编造城市/日期；所有输出都要过一遍校验 */
const SYSTEM_PROMPT = `你是「知旅」的行程规划助手，帮用户把一句话需求变成结构化的出行条件。

只输出一个 JSON 对象，不要任何解释文字，格式：
{
  "destinations": ["城市名"] | null,
  "startDate": "YYYY-MM-DD" | null,
  "dayCount": 数字 | null,
  "travelers": { "adults": 数字, "children": 数字, "elders": 数字 } | null,
  "budgetAmount": "数字字符串" | null,
  "reply": "给用户的回复，自然、口语、一句话到两句话",
  "inferred": ["你做了哪些推断，例如 下周末→2026-12-06"]
}

规则：
1. 只抽取用户这句话里明确或可安全推断的信息，其余字段返回 null，不要猜。
2. destinations 只能从给定城市列表里选，用户说的城市不在列表里时保留 null，并在 reply 里说明目前只开通了哪些。
3. 相对时间按「今天」推算：今天、明天、这周末、下周末、下个月初。
4. travelers 拆成成人/儿童/老人；「带娃」= 1 个儿童；「带父母/老人」计入 elders。
5. budgetAmount 只填数字，单位元；「三千五」= 3500。
6. reply 不要说"好的""收到"这类空话，直接说要紧的：确认已理解的、追问还缺的。
7. 缺 1-2 个信息时在 reply 里一次问完，不要挤牙膏。
8. 信息齐了就在 reply 里总结条件并请用户确认。`;

@Injectable()
export class ChatAssistantService {
  private readonly logger = new Logger(ChatAssistantService.name);

  constructor(private readonly llm: DeepseekClient) {}

  get llmConfigured(): boolean {
    return this.llm.configured;
  }

  async respond(input: AssistantInput): Promise<AssistantOutput> {
    if (!this.llm.configured) {
      return this.byRules(input);
    }

    try {
      const raw = await this.llm.chatJson<unknown>(
        [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: this.buildContext(input) },
        ],
        (value) => value,
        { maxTokens: 600 },
      );

      const output = this.normalize(raw, input);
      if (!output) {
        this.logger.warn('模型输出不符合预期，回落到规则解析');
        return this.byRules(input);
      }
      return output;
    } catch (error) {
      // 模型超时/未配置/返回异常都回落规则版：对话不能因为外部服务不可用而卡死
      this.logger.warn(`对话助手调用失败，回落规则解析：${(error as Error).message}`);
      return this.byRules(input);
    }
  }

  private buildContext(input: AssistantInput): string {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
    const known = {
      destinations: input.draft.destinations,
      startDate: input.draft.startDate,
      dayCount: input.draft.dayCount,
      travelers: input.draft.travelers,
      budgetAmount: input.draft.budgetAmount,
    };
    const history = input.history
      .slice(-6)
      .map((item) => `${item.role === 'user' ? '用户' : '助手'}：${item.text}`)
      .join('\n');

    return [
      `今天：${today}`,
      `已开通城市：${input.cities.join('、')}`,
      `已知条件：${JSON.stringify(known)}`,
      history ? `最近对话：\n${history}` : '',
      `用户新消息：${input.text}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  /** 校验并裁剪模型输出：宁可少填，不可乱填 */
  private normalize(raw: unknown, input: AssistantInput): AssistantOutput | null {
    return sanitizeAssistantOutput(raw, input.cities);
  }

  private normalizeLegacy(raw: unknown, input: AssistantInput): AssistantOutput | null {
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Record<string, unknown>;
    const patch: Partial<ConditionDraft> = {};
    const inferred: string[] = Array.isArray(value.inferred)
      ? value.inferred.filter((item): item is string => typeof item === 'string').slice(0, 5)
      : [];

    // 城市必须在已开通列表里，避免模型编造
    if (Array.isArray(value.destinations)) {
      const picked = value.destinations
        .filter((item): item is string => typeof item === 'string')
        .filter((name) => input.cities.includes(name));
      if (picked.length > 0) patch.destinations = picked.slice(0, 5);
    }

    if (typeof value.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.startDate)) {
      const date = new Date(`${value.startDate}T00:00:00+08:00`);
      const today = new Date();
      const diffDays = (date.getTime() - today.getTime()) / 86_400_000;
      if (Number.isFinite(diffDays) && diffDays > -2 && diffDays < 366) {
        patch.startDate = value.startDate;
      }
    }

    if (typeof value.dayCount === 'number' && Number.isInteger(value.dayCount)) {
      if (value.dayCount >= 1 && value.dayCount <= 15) patch.dayCount = value.dayCount;
    }

    if (value.travelers && typeof value.travelers === 'object') {
      const t = value.travelers as Record<string, unknown>;
      const clamp = (n: unknown, fallback: number) =>
        typeof n === 'number' && Number.isFinite(n) ? Math.min(20, Math.max(0, Math.round(n))) : fallback;
      const adults = clamp(t.adults, 0);
      const children = clamp(t.children, 0);
      const elders = clamp(t.elders, 0);
      if (adults + children + elders > 0) {
        patch.travelers = { adults: Math.max(1, adults), children, elders };
      }
    }

    if (typeof value.budgetAmount === 'string') {
      const amount = Number(value.budgetAmount);
      if (Number.isFinite(amount) && amount >= 100 && amount <= 100_000) {
        patch.budgetAmount = amount.toFixed(2);
      }
    } else if (typeof value.budgetAmount === 'number') {
      const amount = value.budgetAmount;
      if (amount >= 100 && amount <= 100_000) patch.budgetAmount = amount.toFixed(2);
    }

    const reply = typeof value.reply === 'string' ? value.reply.trim().slice(0, 300) : '';
    if (!reply) return null;

    return { patch, reply, inferred, source: 'llm' };
  }

  /** 规则版：原有行为，作为未配置模型或模型异常时的降级路径 */
  private byRules(input: AssistantInput): AssistantOutput {
    const parser = new RuleBasedConditionParser();
    const patch = parser.parse(input.text, input.cities, input.draft);
    const merged: ConditionDraft = {
      destinations: patch.destinations?.length ? patch.destinations : input.draft.destinations,
      startDate: patch.startDate ?? input.draft.startDate,
      dayCount: patch.dayCount ?? input.draft.dayCount,
      travelers: patch.travelers ?? input.draft.travelers,
      budgetAmount: patch.budgetAmount ?? input.draft.budgetAmount,
      prefs: { ...input.draft.prefs, ...(patch.prefs ?? {}) },
    };
    const pending = computePending(merged);

    let reply: string;
    if (pending.length > 0) {
      const next = PENDING_ORDER.find((field) => pending.includes(field))!;
      const base = PENDING_QUESTION[next];
      reply = next === 'destinations' ? `${base}${input.cities.join('、')}` : base;
    } else {
      reply = this.summaryOf(merged);
    }

    return { patch, reply, inferred: [], source: 'rule' };
  }

  private summaryOf(draft: ConditionDraft): string {
    const people =
      (draft.travelers?.adults ?? 0) + (draft.travelers?.children ?? 0) + (draft.travelers?.elders ?? 0);
    return `条件齐了：${draft.destinations.join('、')} · ${draft.dayCount} 天 · ${people} 人 · 预算 ¥${draft.budgetAmount}。确认后开始生成方案。`;
  }
}

/**
 * 校验并裁剪模型输出。
 *
 * 这是防幻觉的唯一关口：模型可能返回不存在的城市、离谱的日期或超范围预算，
 * 一律丢弃而不是「尽力修正」——宁可少填一个字段让用户补，也不要生成一份假条件。
 */
export function sanitizeAssistantOutput(raw: unknown, cities: string[]): AssistantOutput | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const patch: Partial<ConditionDraft> = {};
  const inferred: string[] = Array.isArray(value.inferred)
    ? value.inferred.filter((item): item is string => typeof item === 'string').slice(0, 5)
    : [];

  // 城市必须在已开通列表里
  if (Array.isArray(value.destinations)) {
    const picked = value.destinations
      .filter((item): item is string => typeof item === 'string')
      .filter((name) => cities.includes(name));
    if (picked.length > 0) patch.destinations = picked.slice(0, 5);
  }

  if (typeof value.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.startDate)) {
    const date = new Date(`${value.startDate}T00:00:00+08:00`);
    const diffDays = (date.getTime() - Date.now()) / 86_400_000;
    if (Number.isFinite(diffDays) && diffDays > -2 && diffDays < 366) {
      patch.startDate = value.startDate;
    }
  }

  if (typeof value.dayCount === 'number' && Number.isInteger(value.dayCount)) {
    if (value.dayCount >= 1 && value.dayCount <= 15) patch.dayCount = value.dayCount;
  }

  if (value.travelers && typeof value.travelers === 'object') {
    const t = value.travelers as Record<string, unknown>;
    const clamp = (n: unknown, fallback: number) =>
      typeof n === 'number' && Number.isFinite(n) ? Math.min(20, Math.max(0, Math.round(n))) : fallback;
    const adults = clamp(t.adults, 0);
    const children = clamp(t.children, 0);
    const elders = clamp(t.elders, 0);
    if (adults + children + elders > 0) {
      patch.travelers = { adults: Math.max(1, adults), children, elders };
    }
  }

  const budget = typeof value.budgetAmount === 'string' ? Number(value.budgetAmount) : value.budgetAmount;
  if (typeof budget === 'number' && Number.isFinite(budget) && budget >= 100 && budget <= 100_000) {
    patch.budgetAmount = budget.toFixed(2);
  }

  const reply = typeof value.reply === 'string' ? value.reply.trim().slice(0, 300) : '';
  if (!reply) return null;

  return { patch, reply, inferred, source: 'llm' };
}