import { Injectable } from '@nestjs/common';
import type { ExtractedPlace, GuideConfirmResult, GuideParseResult } from '@zhilv/contracts';
import { DbService } from '../../../shared/db/db.module';
import { ContentService } from '../../content/content.service';
import { addDays, toIsoDate } from '../../../shared/nlp/chinese-number';

interface PoiIndexItem {
  id: number;
  name: string;
  cityCode: string;
  cityName: string;
  suggestedMinutes: number;
  alias: string;
}

/**
 * M06 攻略导入。
 * 规则版解析：把内容库的点位名（含去后缀的别名）与文本片段做包含匹配，
 * 一段里出现多个点位全部收下；没命中的按动词短语猜测并标记待补全。
 * 不保存原文（BR-16），只存字数与解析结果。
 */
@Injectable()
export class GuideService {
  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
  ) {}

  async parse(userId: number, text: string, sourceType: string): Promise<GuideParseResult> {
    const pois = await this.content.listAllVisiblePois();
    const index: PoiIndexItem[] = pois.map((poi) => ({
      ...poi,
      alias: shortAlias(poi.name),
    }));

    const segments = splitSegments(text);
    const extracted: ExtractedPlace[] = [];
    const seen = new Set<number>();

    for (const segment of segments) {
      const hits = index.filter((poi) => {
        if (segment.includes(poi.name)) return true;
        // 别名太短（如「上海」）会把整句误命中，至少 3 个字且不能与城市同名
        if (poi.alias.length < 3) return false;
        if (poi.alias === poi.cityName) return false;
        return segment.includes(poi.alias);
      });

      if (hits.length > 0) {
        for (const poi of hits) {
          if (seen.has(poi.id)) continue;
          seen.add(poi.id);
          extracted.push({
            name: poi.name,
            sourceSnippet: truncate(segment, 40),
            matchedPoiId: poi.id,
            suggestedMinutes: poi.suggestedMinutes,
            pending: false,
          });
        }
        continue;
      }

      // 没匹配到：只在出现明确动词时猜测，避免把整段文字当点位
      const guess = segment.match(/(?:去|逛|游|参观|打卡|吃)([\u4e00-\u9fa5]{2,6})/);
      if (guess) {
        extracted.push({
          name: guess[1],
          sourceSnippet: truncate(segment, 40),
          matchedPoiId: null,
          suggestedMinutes: null,
          pending: true,
        });
      }
    }

    const cities = new Set<string>();
    const byId = new Map(index.map((item) => [item.id, item]));
    for (const place of extracted) {
      const poi = place.matchedPoiId === null ? null : byId.get(place.matchedPoiId);
      if (poi) cities.add(poi.cityName);
    }

    const dayCountGuess = guessDayCount(text);

    const { rows } = await this.db.query(
      `insert into guide_import (user_id, source_type, char_count, extracted, accepted_count)
       values ($1, $2, $3, $4::jsonb, 0)
       returning id`,
      [userId, sourceType, text.length, JSON.stringify(extracted)],
    );
    const id = Number((rows[0] as { id: number }).id);

    return {
      id,
      charCount: text.length,
      extracted,
      cityGuess: [...cities],
      dayCountGuess,
    };
  }

  async confirm(userId: number, importId: number, poiIds?: number[]): Promise<GuideConfirmResult> {
    const { rows } = await this.db.query(
      `select id, extracted from guide_import where id = $1 and user_id = $2`,
      [importId, userId],
    );
    const row = rows[0] as { id: number; extracted: ExtractedPlace[] } | undefined;
    if (!row) {
      throw new Error('导入记录不存在');
    }

    const all = row.extracted ?? [];
    const accepted =
      poiIds && poiIds.length > 0
        ? all.filter((item) => item.matchedPoiId !== null && poiIds.includes(item.matchedPoiId))
        : all.filter((item) => item.matchedPoiId !== null);

    await this.db.query(`update guide_import set accepted_count = $2 where id = $1`, [
      importId,
      accepted.length,
    ]);

    const matched = await this.content.listAllVisiblePois();
    const byId = new Map(matched.map((item) => [item.id, item]));
    const cities = [
      ...new Set(
        accepted
          .map((item) => byId.get(item.matchedPoiId as number)?.cityName)
          .filter((name): name is string => Boolean(name)),
      ),
    ];

    return {
      accepted,
      condition: {
        destinations: cities,
        startDate: toIsoDate(addDays(new Date(), 1)),
        dayCount: Math.max(1, Math.min(cities.length + 1, 5)),
        travelers: { adults: 2, children: 0, elders: 0 },
        budgetAmount: '3000.00',
        budgetEstimated: true,
        prefs: { crowd: [], interest: [], pace: [], budget: [] },
        mustVisit: accepted.map((item) => item.matchedPoiId as number),
      },
    };
  }
}

function splitSegments(text: string): string[] {
  return text
    .split(/[\n\r。！!；;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);
}

/** 去掉括号说明与常见后缀，得到更可能出现在口语里的短名 */
function shortAlias(name: string): string {
  const cleaned = name.replace(/[（(].*?[)）]/g, '').trim();
  return cleaned
    .replace(/(景区|街区|历史街区|公园|博物院|博物馆|纪念馆|风景区|旅游区)$/, '')
    .trim();
}

/** 「D1 / 第2天」这类标记用来猜天数 */
function guessDayCount(text: string): number | null {
  const matches = [...text.matchAll(/(?:D|第)\s*(\d{1,2})\s*天?/gi)].map((item) => Number(item[1]));
  if (matches.length === 0) return null;
  return Math.min(Math.max(...matches), 15);
}

function truncate(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length)}…`;
}
