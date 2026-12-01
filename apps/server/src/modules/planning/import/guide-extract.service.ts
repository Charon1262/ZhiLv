import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import { DeepseekClient } from '../../../shared/llm/deepseek.client';
import { normalizeName } from './guide-verify.service';

/** 参与解析的正文上限：超过部分不送模型，避免 token 失控（合同约定 8000 字） */
export const MAX_EXTRACT_CHARS = 8000;
/** 单次最多抽取的点位数 */
export const MAX_EXTRACT_PLACES = 20;
/** 正文短于这个长度时不要求必须有地点（避免「求推荐」这类短句被判成失败） */
const MIN_EMPTY_CHECK_CHARS = 60;

export type GuidePoiType = 'sight' | 'food' | 'stay';

export interface ExtractedPlaceDraft {
  name: string;
  evidence: string;
  type: GuidePoiType;
  dayIndex: number | null;
  orderIndex: number;
  durationHint: number | null;
  cityHint: string | null;
}

export interface GuideExtractResult {
  cities: string[];
  dayCount: number | null;
  places: ExtractedPlaceDraft[];
  /** 正文是否被截断，调用方据此给用户提示 */
  truncated: boolean;
}

const SYSTEM_PROMPT = `你是旅游攻略结构化抽取器。只输出 JSON，不要解释、不要 Markdown。

任务：从用户粘贴的攻略正文中抽取城市、天数、地点。

硬规则：
1. places 只收「有具体名称、可实地到访」的地点（景点、餐厅、住宿）。类别词（本帮菜、小吃、网红店）、动作短语（逛老街）、时间、交通方式、价格、心得，都不是地点，绝对不要输出。
2. name 用通行规范名，可在原文基础上补全（如「南博」→「南京博物院」），但不得编造原文没有的地点。
3. evidence 必须是原文里出现过的原样片段（不超过 40 字），用于服务端核对；不要改写、不要翻译、不要补标点。
4. type 只能是 sight / food / stay 三者之一。
5. 原文有「Day1 / 第一天 / D2」这类分天结构时，把地点归入 dayIndex（从 1 开始）；没有分天结构时给 null。
6. orderIndex 按地点在原文中出现的先后顺序，从 1 开始递增。
7. durationHint 是建议游玩分钟数（整数），判断不了给 null。
8. cityHint 是该地点所在城市；全文只有一个城市时可以都给同一个城市名。
9. cities 是原文提到的城市名数组（按出现顺序去重）。
10. dayCount 是攻略明确的天数（如「3 天 2 晚」→ 3）；没有明确表述给 null，不要猜。

输出 JSON 形状：
{
  "cities": ["上海"],
  "dayCount": 2,
  "places": [
    { "name": "南京路步行街", "evidence": "9:00 南京路步行街：逛百年商业街", "type": "sight",
      "dayIndex": 1, "orderIndex": 1, "durationHint": 90, "cityHint": "上海" }
  ]
}`;

/**
 * 攻略语义抽取（M06）。
 * 只负责「把文本变成结构化候选」，不做地名真实性校验——那是核验服务的职责。
 * 原文不落库、不打日志（BR-16）。
 */
@Injectable()
export class GuideExtractService {
  private readonly logger = new Logger(GuideExtractService.name);

  constructor(private readonly llm: DeepseekClient) {}

  get configured(): boolean {
    return this.llm.configured;
  }

  async extract(text: string): Promise<GuideExtractResult> {
    const truncated = text.length > MAX_EXTRACT_CHARS;
    const body = truncated ? text.slice(0, MAX_EXTRACT_CHARS) : text;

    // 模型偶尔会返回「合法但为空」的 JSON；正文够长却一个地点都没有，多半是偶发失败，
    // 重试一次仍为空就明确告知用户，而不是回一个「识别到 0 个点位」的假成功。
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const output = await this.ask(body);
      const places = this.keepEvidence(output.places, body).slice(0, MAX_EXTRACT_PLACES);
      if (places.length > 0 || body.trim().length <= MIN_EMPTY_CHECK_CHARS) {
        return {
          cities: dedupe(output.cities).slice(0, 5),
          dayCount: output.dayCount,
          places,
          truncated,
        };
      }
    }

    throw new ServiceUnavailableException({
      code: ErrorCode.GuideParseFailed,
      message: '没能从这段内容里识别出地点，请换个写法或稍后重试',
    });
  }

  private async ask(body: string): Promise<{
    cities: string[];
    dayCount: number | null;
    places: ExtractedPlaceDraft[];
  }> {
    let raw: unknown;
    try {
      raw = await this.llm.chatJson(
        [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `攻略正文：\n${body}` },
        ],
        (value) => value,
        { maxTokens: 2000 },
      );
    } catch (error) {
      // 模型未配置 / 超时 / 返回不合法：统一转成「解析服务暂不可用」，不返回半成品
      this.logger.warn(`攻略抽取失败：${(error as Error).message}`);
      throw new ServiceUnavailableException({
        code: ErrorCode.GuideParseFailed,
        message: '解析服务暂不可用，请稍后重试，或改用表单 / 直接说',
      });
    }

    const output = parseModelOutput(raw);
    if (!output) {
      throw new ServiceUnavailableException({
        code: ErrorCode.GuideParseFailed,
        message: '解析结果不完整，请稍后重试或换一段内容',
      });
    }
    return output;
  }

  /**
   * evidence 必须在原文中出现，否则丢弃该项——这是防模型编造地点的硬校验。
   * 模型偶尔漏给 evidence：退化为「用 name 在原文里定位」，定位不到同样丢弃。
   */
  private keepEvidence(places: ExtractedPlaceDraft[], text: string): ExtractedPlaceDraft[] {
    const haystack = normalizeName(text);
    const kept: ExtractedPlaceDraft[] = [];

    for (const place of places) {
      const evidence = place.evidence.trim();
      if (evidence && haystack.includes(normalizeName(evidence))) {
        kept.push({ ...place, evidence: truncate(evidence, 40) });
        continue;
      }

      const located = locateSnippet(text, place.name);
      if (located) {
        kept.push({ ...place, evidence: located });
        continue;
      }

      this.logger.debug(`丢弃无法在原文定位的点位：${place.name}`);
    }

    return kept.map((place, index) => ({ ...place, orderIndex: index + 1 }));
  }
}

/** 从原文里截取包含该名称的片段，作为 evidence 兜底 */
function locateSnippet(text: string, name: string): string | null {
  const index = text.indexOf(name);
  if (index < 0) return null;
  const start = Math.max(0, index - 12);
  const end = Math.min(text.length, index + name.length + 16);
  return truncate(text.slice(start, end).replace(/\s+/g, ' ').trim(), 40);
}

/** 模型输出只做形状收敛，任何越界字段一律重新计算 */
function parseModelOutput(raw: unknown): {
  cities: string[];
  dayCount: number | null;
  places: ExtractedPlaceDraft[];
} | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;

  const cities = Array.isArray(value.cities)
    ? value.cities.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  const dayCountRaw = value.dayCount;
  const dayCount =
    typeof dayCountRaw === 'number' && Number.isFinite(dayCountRaw) && dayCountRaw >= 1 && dayCountRaw <= 15
      ? Math.round(dayCountRaw)
      : null;

  if (!Array.isArray(value.places)) return null;

  const places: ExtractedPlaceDraft[] = [];
  value.places.forEach((item, index) => {
    if (typeof item !== 'object' || item === null) return;
    const place = item as Record<string, unknown>;
    const name = typeof place.name === 'string' ? place.name.trim() : '';
    const type = toPoiType(place.type);
    if (!name || !type) return;

    places.push({
      name: truncate(name, 128),
      evidence: typeof place.evidence === 'string' ? place.evidence.trim() : '',
      type,
      dayIndex:
        typeof place.dayIndex === 'number' && place.dayIndex >= 1 && place.dayIndex <= 15
          ? Math.round(place.dayIndex)
          : null,
      orderIndex: index + 1,
      durationHint:
        typeof place.durationHint === 'number' && place.durationHint > 0 && place.durationHint <= 600
          ? Math.round(place.durationHint)
          : null,
      cityHint: typeof place.cityHint === 'string' && place.cityHint.trim() ? place.cityHint.trim() : null,
    });
  });

  return { cities, dayCount, places };
}

function toPoiType(value: unknown): GuidePoiType | null {
  return value === 'sight' || value === 'food' || value === 'stay' ? value : null;
}

function dedupe(list: string[]): string[] {
  return [...new Set(list.map((item) => item.trim()).filter(Boolean))];
}

function truncate(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length)}…`;
}
