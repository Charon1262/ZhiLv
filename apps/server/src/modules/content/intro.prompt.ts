/**
 * 景点介绍提示词与输出校验。
 * 设计见 docs/design/08.景点图文补全设计.md §6.2 / §6.3。
 * 单独成文件是为了让禁用词表与校验规则可以被单测直接覆盖。
 */

import { z } from 'zod';
import type { ChatMessage } from '../../shared/llm/deepseek.client';

/** 生成上下文只来自自有库字段（设计 §6.1），不放入攻略原文与第三方文本 */
export interface IntroPromptInput {
  name: string;
  city: string;
  poiType: string;
  address: string | null;
  openHours: string | null;
  avgCost: string | null;
  suggestedMinutes: number | null;
  tags: string[];
}

/** 低于该长度视为信息量不足，直接判 failed */
export const INTRO_MIN_CHARS = 60;
/** 超过该长度截断（设计 §6.3 允许截断到 240 而不判失败） */
export const INTRO_MAX_CHARS = 240;

export const INTRO_SYSTEM_PROMPT = [
  '你是资深旅行内容编辑，为旅行规划产品撰写景点介绍。',
  '只输出 JSON：{"intro": "..."}，不要输出解释、前言或 Markdown 代码块。',
].join('\n');

/**
 * 营销词：命中即 failed，避免介绍写成广告。
 * 刻意不含「人间」——苏州/杭州的常见说法是「人间天堂」，收进来会把正常文案误杀。
 */
const MARKETING_WORDS = ['必去', '网红', '打卡', '绝美', '宝藏', '出片', '天花板'] as const;

/** 违禁词：提及第三方平台 / 攻略 / 传闻，命中即 failed */
const FORBIDDEN_WORDS = ['攻略', '小红书', '点评', '网友', '据说', '抖音', '携程', '马蜂窝'] as const;

/** 编造价格：两位数以上数字 + 「元」，防止正文重复或虚构票价 */
const FABRICATED_PRICE_PATTERN = /\d{2,}\s*元/;

/** 超长截断时优先在这些句读处收尾，避免断在句子中间 */
const SENTENCE_ENDINGS = ['。', '；', ';', '！', '？'] as const;

export type IntroFailReason = 'too_short' | 'marketing_words' | 'forbidden_words' | 'fabricated_price';

/** 模型输出解析：只认一个 intro 字符串字段 */
export const introOutputSchema = z.object({ intro: z.string() });

/** 按设计 §6.2 的骨架拼装：字段 + 6 条写作要求 */
export function buildIntroMessages(input: IntroPromptInput): ChatMessage[] {
  const user = [
    `景点名称：${input.name}`,
    `所在城市：${input.city}`,
    `类型：${poiTypeLabel(input.poiType)}`,
    `地址：${input.address ?? '未知'}`,
    `现有开放时间：${input.openHours ?? '未知'}`,
    `现有门票/人均：${input.avgCost ?? '未知'}`,
    `建议游览时长：${input.suggestedMinutes === null ? '未知' : `${input.suggestedMinutes} 分钟`}`,
    `标签：${input.tags.length > 0 ? input.tags.join('、') : '无'}`,
    '',
    '写作要求：',
    '1. 120–200 字，中文，单段落，不换行，不用 Markdown、不用列表、不用数字编号；',
    '2. 交代「是什么、为什么值得去、适合什么样的游览方式」，突出与标签相符的特色；',
    '3. 不得编造票价、开放时间、交通线路、预约方式等具体数字或政策——这些已在页面单独展示，正文不要重复；',
    '4. 不使用「必去」「网红」「打卡」「绝美」「宝藏」等营销词，不写「网友评价」「据说」；',
    '5. 不提及任何第三方平台、攻略、点评、APP；',
    '6. 资料不足时用稳妥描述（如「以园林景观与历史建筑为主」），不要补细节凑字数。',
  ].join('\n');

  return [
    { role: 'system', content: INTRO_SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

/**
 * 机器规则校验：先判长度，再判禁用词。
 * 校验失败不写库（设计 §6.3 注释），保证审核队列里只剩「过了机器规则」的文本。
 */
export function validateIntro(
  raw: string,
): { ok: true; text: string } | { ok: false; reason: IntroFailReason } {
  const normalized = normalize(raw);
  if (normalized.length < INTRO_MIN_CHARS) return { ok: false, reason: 'too_short' };

  if (MARKETING_WORDS.some((word) => normalized.includes(word))) {
    return { ok: false, reason: 'marketing_words' };
  }
  if (FORBIDDEN_WORDS.some((word) => normalized.includes(word))) {
    return { ok: false, reason: 'forbidden_words' };
  }
  if (FABRICATED_PRICE_PATTERN.test(normalized)) {
    return { ok: false, reason: 'fabricated_price' };
  }

  return { ok: true, text: normalized.length > INTRO_MAX_CHARS ? truncate(normalized) : normalized };
}

/** 去首尾空白，连续换行压成单个空格，保证单段落文本的长度判断稳定 */
function normalize(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function truncate(text: string): string {
  const head = text.slice(0, INTRO_MAX_CHARS);
  let lastEnd = -1;
  for (const mark of SENTENCE_ENDINGS) {
    const index = head.lastIndexOf(mark);
    if (index > lastEnd) lastEnd = index;
  }
  // 句读位置过于靠前时会切出过短文本，此时退化成硬截断
  if (lastEnd + 1 >= INTRO_MIN_CHARS) return head.slice(0, lastEnd + 1).trimEnd();
  return head.trimEnd();
}

/** 类型用中文说明，模型对「景点」的理解比 sight 稳定 */
function poiTypeLabel(poiType: string): string {
  if (poiType === 'sight') return '景点';
  if (poiType === 'food') return '餐饮';
  if (poiType === 'stay') return '住宿';
  return poiType;
}
