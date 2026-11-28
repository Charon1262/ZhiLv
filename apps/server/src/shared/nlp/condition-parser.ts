import { Injectable } from '@nestjs/common';
import type { ConditionDraft, PendingField } from '@zhilv/contracts';
import { extractNumber, parseRelativeDate, toIsoDate, addDays } from './chinese-number';

/**
 * 条件解析器接口：M05 对话 / M06 导入共用。
 * 当前实现是规则版（RuleBasedConditionParser），大模型接入时新增 LlmConditionParser
 * 并在 PlanningModule 里替换 provider 即可，上层业务不用改。
 */
export interface ConditionParser {
  parse(text: string, knownCities: string[], draft: ConditionDraft): Partial<ConditionDraft>;
}

export const CONDITION_PARSER = Symbol('CONDITION_PARSER');

@Injectable()
export class RuleBasedConditionParser implements ConditionParser {
  parse(text: string, knownCities: string[], draft: ConditionDraft): Partial<ConditionDraft> {
    const patch: Partial<ConditionDraft> = {};
    const normalized = text.replace(/\s+/g, '');

    // 城市：直接匹配已开通城市名
    const cities = knownCities.filter((name) => normalized.includes(name));
    if (cities.length > 0) patch.destinations = cities;

    // 天数：「三天」「3天」「住两晚」
    const days = extractNumber(/([\d一二三四五六七八九十两]+)\s*天/, normalized);
    if (days && days > 0 && days <= 15) patch.dayCount = days;

    // 同行人：「2大1小」「两大一小」「3人」「带娃」
    const adultsChildren = normalized.match(/([\d一二三四五六七八九十两]+)\s*[大成人]+\s*([\d一二三四五六七八九十两]+)\s*[小儿童]+/);
    if (adultsChildren) {
      const adults = extractNumber(/([\d一二三四五六七八九十两]+)/, adultsChildren[1]) ?? 2;
      const children = extractNumber(/([\d一二三四五六七八九十两]+)/, adultsChildren[2]) ?? 1;
      patch.travelers = { adults, children, elders: 0 };
    } else {
      const people = extractNumber(/([\d一二三四五六七八九十两]+)\s*人/, normalized);
      if (people && people > 0 && people <= 20) {
        patch.travelers = { adults: people, children: 0, elders: 0 };
      } else if (/带娃|亲子|孩子|小孩/.test(normalized)) {
        patch.travelers = {
          adults: draft.travelers?.adults ?? 2,
          children: draft.travelers?.children || 1,
          elders: draft.travelers?.elders ?? 0,
        };
      }
    }

    // 预算：「预算三千五」「3500」「3千5」
    const budgetMatch =
      normalized.match(/预算[^\d一二三四五六七八九十两百千]*([\d一二三四五六七八九十两百千]+)/) ??
      normalized.match(/([\d一二三四五六七八九十两百千]+)\s*(?:元|块)/);
    if (budgetMatch) {
      const raw = budgetMatch[1];
      const isQian = raw.includes('千');
      const value = extractNumber(/([\d一二三四五六七八九十两百千]+)/, raw);
      if (value) {
        const amount = isQian && value < 1000 ? value * 1000 : value;
        if (amount >= 100 && amount <= 100_000) patch.budgetAmount = amount.toFixed(2);
      }
    }

    // 日期：绝对日期 / 明天 / 下周末
    const date = parseRelativeDate(normalized);
    if (date) patch.startDate = date;

    // 偏好：命中标签名即视为偏好
    const interests = ['美食', '人文', '自然', '亲子乐园', '夜景', '购物', '摄影'];
    const hit = interests.filter((item) => normalized.includes(item));
    if (hit.length > 0) patch.prefs = { ...draft.prefs, interest: hit };

    return patch;
  }
}

/** 追问顺序：目的地 → 日期 → 天数 → 同行人 → 预算 */
export const PENDING_ORDER: PendingField[] = [
  'destinations',
  'startDate',
  'dayCount',
  'travelers',
  'budgetAmount',
];

export const PENDING_QUESTION: Record<PendingField, string> = {
  destinations: '想去哪个城市？目前开通了这些：',
  startDate: '大概什么时候出发？',
  dayCount: '玩几天？',
  travelers: '几个人去？有小孩或老人吗？',
  budgetAmount: '这趟大概预算多少？',
};

export function computePending(draft: ConditionDraft): PendingField[] {
  const pending: PendingField[] = [];
  if (draft.destinations.length === 0) pending.push('destinations');
  if (!draft.startDate) pending.push('startDate');
  if (!draft.dayCount) pending.push('dayCount');
  if (!draft.travelers || draft.travelers.adults < 1) pending.push('travelers');
  if (!draft.budgetAmount) pending.push('budgetAmount');
  return pending;
}

/** 从条件草稿生成可提交的 Condition */
export function draftToCondition(draft: ConditionDraft) {
  const dayCount = draft.dayCount ?? 1;
  const startDate = draft.startDate ?? toIsoDate(addDays(new Date(), 1));
  return {
    destinations: draft.destinations,
    startDate,
    dayCount,
    travelers: draft.travelers ?? { adults: 2, children: 0, elders: 0 },
    budgetAmount: draft.budgetAmount ?? '3000.00',
    budgetEstimated: !draft.budgetAmount,
    prefs: draft.prefs,
  };
}

export function emptyDraft(): ConditionDraft {
  return {
    destinations: [],
    startDate: null,
    dayCount: null,
    travelers: null,
    budgetAmount: null,
    prefs: { crowd: [], interest: [], pace: [], budget: [] },
  };
}
