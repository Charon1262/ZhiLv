import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  GuideConfirmInput,
  GuideConfirmResult,
  GuideImportInput,
  GuideImportSource,
  GuideParseResult,
  GuidePlace,
  GuideWarning,
  AnchorPlace,
} from '@zhilv/contracts';
import { AnalyticsService } from '../../../shared/analytics/analytics.module';
import { RedisService } from '../../../shared/cache/redis.module';
import { DbService } from '../../../shared/db/db.module';
import { ContentService } from '../../content/content.service';
import { GuideExtractService, type GuidePoiType } from './guide-extract.service';
import { GuideLinkException, GuideLinkService } from './guide-link.service';
import { GuideVerifyService } from './guide-verify.service';

/** 高德核验整批超时预算：超时就降级为「未核实」，不拖住解析 */
const AMAP_BUDGET_MS = 8000;
/** 高德个人 Key 有 QPS 限制，串行调用留间隔 */
const AMAP_INTERVAL_MS = 200;

/** 攻略导入限流：文本与链接共用同一个计数，合计 5 次/分钟（设计 07 §8.3） */
const GUIDE_RATE_LIMIT = 5;
const GUIDE_RATE_WINDOW_SECONDS = 60;

/** 品类默认时长（高德不提供，模型也没给时的兜底） */
const DEFAULT_MINUTES: Record<GuidePoiType, number> = { sight: 90, food: 60, stay: 0 };

/**
 * 解析结果的持久化形态：在对外契约之外多存几个定位/入库所需字段。
 * 不存原文，只存来源片段（BR-16）。
 */
interface StoredGuidePlace extends GuidePlace {
  cityCode: string | null;
  destinationId: number | null;
  /** 高德 POI id，确认入库时写 vendor_ref 去重 */
  vendorRef: string | null;
  address: string | null;
  openHours: string | null;
  /** 时长是否来自模型/内容库（默认值不算「有信息」，不参与完整度加分） */
  minutesEstimated: boolean;
}

interface GuideImportRow {
  id: number;
  extracted: StoredGuidePlace[];
  trip_id: number | null;
}

/** 送进抽取链路的正文 + 来源信息：文本导入时正文来自入参，链接导入时来自抓取 */
interface ResolvedGuideText {
  text: string;
  source: GuideImportSource;
}

/**
 * M06 攻略导入。
 * 流程：语义抽取 → 内容库匹配 → 高德核验 → 存解析记录（不写 poi）；
 * 用户确认后才把「核验通过的库外点位」写进内容库（BR-16：解析阶段只读）。
 */
@Injectable()
export class GuideService {
  private readonly logger = new Logger(GuideService.name);

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly extract: GuideExtractService,
    private readonly verify: GuideVerifyService,
    private readonly analytics: AnalyticsService,
    private readonly link: GuideLinkService,
    private readonly redis: RedisService,
  ) {}

  async parse(userId: number, input: GuideImportInput): Promise<GuideParseResult> {
    // 限流放在最前：文本与链接共用同一个键，超限时两者一起被挡（设计 07 §8.3）
    await this.enforceRateLimit(userId);

    const { text, source } = await this.resolveSource(userId, input);
    const extracted = await this.extract.extract(text);

    // 城市候选：模型给的城市 + 每个点位的城市提示
    const cityNames = collectCities(extracted.cities, extracted.places);
    const destinations = await this.content.findDestinationsByNames(cityNames);
    const destinationByName = new Map(destinations.map((item) => [item.name, item]));

    const openCityCodes = destinations.filter((item) => item.status === 'open').map((item) => item.cityCode);
    const library = await this.content.listPoisForMatching(openCityCodes);

    const stored: StoredGuidePlace[] = [];
    let amapUnavailable = !this.verify.amapConfigured;
    const deadline = Date.now() + AMAP_BUDGET_MS;

    for (const [index, draft] of extracted.places.entries()) {
      const cityName = draft.cityHint ?? extracted.cities[0] ?? null;
      const destination = cityName ? destinationByName.get(cityName) ?? null : null;
      const cityOpened = destination?.status === 'open';
      const cityCode = destination?.cityCode ?? null;

      const matched =
        cityOpened && cityCode
          ? this.verify.matchLibrary(draft.name, draft.type, cityCode, library)
          : null;

      const base: StoredGuidePlace = {
        key: `e${index + 1}`,
        name: draft.name,
        type: draft.type,
        evidence: draft.evidence,
        status: 'unverified',
        matchedPoiId: null,
        cityName,
        cityCode,
        destinationId: destination?.id ?? null,
        cityOpened,
        dayIndex: draft.dayIndex,
        orderIndex: draft.orderIndex,
        suggestedMinutes: draft.durationHint ?? DEFAULT_MINUTES[draft.type],
        estimatedCost: null,
        coordinate: null,
        vendorRef: null,
        address: null,
        openHours: null,
        minutesEstimated: draft.durationHint === null,
      };

      if (matched) {
        stored.push({
          ...base,
          status: 'matched',
          matchedPoiId: matched.id,
          name: matched.name,
          type: matched.poiType,
          suggestedMinutes: draft.durationHint ?? matched.suggestedMinutes,
          minutesEstimated: draft.durationHint === null,
          // 库内点位有可信人均价，直接带给生成器，避免预算按品类默认值瞎估
          estimatedCost: matched.avgCost.toFixed(2),
          coordinate:
            matched.lat !== null && matched.lng !== null
              ? { lat: matched.lat, lng: matched.lng }
              : null,
        });
        continue;
      }

      // 城市未开通、或高德已不可用：不再浪费配额，直接标「未核实」
      if (!cityOpened || !cityName || amapUnavailable || Date.now() > deadline) {
        stored.push(base);
        continue;
      }

      const outcome = await this.verify.verifyByAmap(draft.name, cityName, draft.type);
      if (outcome.state === 'unavailable') {
        amapUnavailable = true;
        stored.push(base);
      } else if (outcome.state === 'verified') {
        const { detail, type } = outcome;
        stored.push({
          ...base,
          status: 'verified',
          type,
          name: detail.name,
          suggestedMinutes: draft.durationHint ?? DEFAULT_MINUTES[type],
          minutesEstimated: draft.durationHint === null,
          coordinate:
            detail.lat !== null && detail.lng !== null ? { lat: detail.lat, lng: detail.lng } : null,
          vendorRef: detail.id,
          address: detail.address,
          openHours: detail.openHours,
        });
      } else {
        stored.push(base);
      }

      await sleep(AMAP_INTERVAL_MS);
    }

    const cities = await Promise.all(
      cityNames.map(async (name) => {
        const destination = destinationByName.get(name);
        if (!destination || destination.status !== 'open') {
          return { name, opened: false, poiCount: 0 };
        }
        return {
          name,
          opened: true,
          poiCount: await this.content.countVisiblePoisByCity(destination.cityCode),
        };
      }),
    );

    const dayCountGuess = guessDayCount(text, stored, extracted.dayCount);
    const warnings = buildWarnings({
      truncated: extracted.truncated,
      amapUnavailable,
      cities,
      dayCountValue: dayCountGuess.value,
    });

    const { rows } = await this.db.query(
      `insert into guide_import
         (user_id, source_type, char_count, extracted, city_guess, day_count_guess, accepted_count)
       values ($1, $2, $3, $4::jsonb, $5::jsonb, $6, 0)
       returning id`,
      [
        userId,
        input.sourceType,
        text.length,
        JSON.stringify(stored),
        JSON.stringify(cities.map((city) => ({ name: city.name, opened: city.opened }))),
        dayCountGuess.value,
      ],
    );
    const id = Number((rows[0] as { id: number }).id);

    const usable = stored.filter((place) => place.status !== 'unverified').length;
    await this.analytics.record({
      eventName: 'guide_imported',
      userId,
      props: {
        sourceType: input.sourceType,
        charCount: text.length,
        total: stored.length,
        usable,
        // 链接导入能否展示来源标题，直接反映 SSR 状态是否完整，用于观察反爬变化
        sourceTitlePresent: (source.title ?? '').length > 0,
      },
    });

    this.logger.log(
      `攻略解析完成 userId=${userId} source=${input.sourceType} 点位=${stored.length} 可用=${usable}`,
    );

    return {
      id,
      charCount: text.length,
      places: stored.map(toPublicPlace),
      cities,
      dayCountGuess,
      warnings,
      counts: {
        total: stored.length,
        usable,
        unverified: stored.length - usable,
      },
      importSource: source,
    };
  }

  /**
   * 取要解析的正文：文本导入直接用入参，链接导入先抓页面。
   * 抓取失败不写 `guide_import`、不返回部分结果，只记一条失败埋点（§7 规则 1 / §8.4）。
   */
  private async resolveSource(userId: number, input: GuideImportInput): Promise<ResolvedGuideText> {
    if (input.sourceType === 'link') {
      try {
        return await this.link.resolve(input.link ?? '');
      } catch (error) {
        if (error instanceof GuideLinkException) {
          await this.analytics.record({
            eventName: 'guide_link_failed',
            userId,
            props: { reason: error.reason },
          });
        }
        throw error;
      }
    }

    const text = input.text?.trim() ?? '';
    if (!text) {
      // 契约已保证 text 非空，这里只兜内部调用，避免把空正文送去模型
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: '请粘贴攻略内容',
        data: { errors: [{ field: 'text', reason: '请粘贴攻略内容' }] },
      });
    }
    return { text, source: textImportSource() };
  }

  /** 攻略导入限流：INCR + EXPIRE，窗口内超过 5 次直接 429（§8.3） */
  private async enforceRateLimit(userId: number): Promise<void> {
    const bucket = `zhilv:rl:guide:${userId}`;
    const count = await this.redis.client.incr(bucket);
    if (count === 1) {
      await this.redis.client.expire(bucket, GUIDE_RATE_WINDOW_SECONDS);
    }
    if (count > GUIDE_RATE_LIMIT) {
      this.logger.warn(`攻略导入触发限流 userId=${userId} count=${count}`);
      throw new HttpException(
        { code: ErrorCode.RateLimited, message: '操作过于频繁，请稍后再试' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async confirm(userId: number, importId: number, input: GuideConfirmInput): Promise<GuideConfirmResult> {
    const { rows } = await this.db.query(
      `select id, extracted, trip_id from guide_import where id = $1 and user_id = $2`,
      [importId, userId],
    );
    const row = rows[0] as GuideImportRow | undefined;
    if (!row) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '导入记录不存在' });
    }
    if (row.trip_id !== null) {
      throw new ConflictException({
        code: ErrorCode.Conflict,
        message: '这份导入已经生成过行程，请重新解析后再试',
      });
    }

    const stored = row.extracted ?? [];
    const selected: StoredGuidePlace[] = [];
    for (const key of input.keys) {
      const place = stored.find((item) => item.key === key);
      // 只接受本次解析记录里确实存在的 key，防止越权塞入别人的点位
      if (place) selected.push(place);
    }
    if (selected.length === 0) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: '所选点位已不存在，请重新解析',
      });
    }

    const accepted: GuideConfirmResult['accepted'] = [];
    const dropped: GuideConfirmResult['dropped'] = [];
    const anchors: AnchorPlace[] = [];
    // 条件对象用城市名表达，按点位出现顺序去重
    const destinations: string[] = [];

    for (const place of selected) {
      if (!place.cityOpened || !place.cityCode) {
        dropped.push({ key: place.key, name: place.name, reason: 'city_not_opened' });
        continue;
      }

      let poiId = place.matchedPoiId;
      if (place.status === 'verified' && place.vendorRef && place.destinationId !== null) {
        poiId = await this.content.insertImportedPoi({
          destinationId: place.destinationId,
          poiType: place.type,
          name: place.name,
          address: place.address,
          lat: place.coordinate?.lat ?? null,
          lng: place.coordinate?.lng ?? null,
          openHours: place.openHours,
          suggestedMinutes: place.suggestedMinutes,
          // 导入阶段拿不到可信人均价，留空由生成阶段按品类估，不伪造
          avgCost: null,
          vendorRef: place.vendorRef,
          completenessScore: completenessOf(place),
        });
      }

      // 有 poiId 就说明是库内点位或刚入库的核验点位；没有的是占位节点
      const verified = poiId !== null;
      accepted.push({ key: place.key, name: place.name, poiId, verified });
      anchors.push({
        poiId,
        name: place.name,
        type: place.type,
        cityCode: place.cityCode,
        dayIndex: place.dayIndex,
        orderIndex: place.orderIndex,
        suggestedMinutes: place.suggestedMinutes,
        estimatedCost: place.estimatedCost,
        verified,
      });
      if (place.cityName && !destinations.includes(place.cityName)) {
        destinations.push(place.cityName);
      }
    }

    if (destinations.length === 0) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: '所选点位所在城市暂未开通，请改选已开通城市',
      });
    }
    if (input.dayCount < destinations.length) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: '天数不能少于城市数量，否则每个城市都排不下',
      });
    }

    await this.db.query(`update guide_import set accepted_count = $2 where id = $1`, [
      importId,
      accepted.length,
    ]);

    await this.analytics.record({
      eventName: 'guide_confirmed',
      userId,
      props: { accepted: accepted.length, unverified: accepted.filter((item) => !item.verified).length },
    });

    return {
      condition: {
        destinations,
        startDate: input.startDate,
        dayCount: input.dayCount,
        travelers: {
          adults: input.travelers.adults,
          children: input.travelers.children,
          elders: input.travelers.elders,
        },
        budgetAmount: input.budgetAmount,
        // 预算是用户自己填的，不是系统估算
        budgetEstimated: false,
        prefs: input.prefs ?? { crowd: [], interest: [], pace: [], budget: [] },
        mustVisit: anchors
          .map((anchor) => anchor.poiId)
          .filter((poiId): poiId is number => poiId !== null),
        anchorPlaces: anchors,
        guideImportId: importId,
      },
      accepted,
      dropped,
    };
  }
}

/** 文本导入没有来源可展示：字段恒为 null / 空数组，前端据此不渲染来源卡 */
function textImportSource(): GuideImportSource {
  return { type: 'text', title: null, author: null, noteId: null, images: [] };
}

/** 对外契约字段：去掉定位/入库用的内部字段 */
function toPublicPlace(place: StoredGuidePlace): GuidePlace {
  return {
    key: place.key,
    name: place.name,
    type: place.type,
    evidence: place.evidence,
    status: place.status,
    matchedPoiId: place.matchedPoiId,
    cityName: place.cityName,
    cityOpened: place.cityOpened,
    dayIndex: place.dayIndex,
    orderIndex: place.orderIndex,
    suggestedMinutes: place.suggestedMinutes,
    estimatedCost: place.estimatedCost,
    coordinate: place.coordinate,
  };
}

function collectCities(cities: string[], places: Array<{ cityHint: string | null }>): string[] {
  const ordered: string[] = [];
  for (const name of [...cities, ...places.map((place) => place.cityHint)]) {
    const trimmed = name?.trim();
    if (trimmed && !ordered.includes(trimmed)) ordered.push(trimmed);
  }
  return ordered.slice(0, 5);
}

/** 天数推断：分天标记 > 「N天M晚」 > 模型给的天数；都没有就返回 null，让用户自己选 */
function guessDayCount(
  text: string,
  places: Array<{ dayIndex: number | null }>,
  modelDayCount: number | null,
): { value: number | null; source: 'text' | 'inferred' | null } {
  const markers = places
    .map((place) => place.dayIndex)
    .filter((day): day is number => typeof day === 'number' && day >= 1);
  if (markers.length > 0) {
    return { value: Math.min(Math.max(...markers), 15), source: 'text' };
  }

  const explicit = text.match(/(\d{1,2})\s*天\s*(?:\d{1,2}\s*晚)?/);
  if (explicit) {
    const value = Number(explicit[1]);
    if (value >= 1 && value <= 15) return { value, source: 'text' };
  }

  if (modelDayCount !== null) return { value: modelDayCount, source: 'inferred' };
  return { value: null, source: null };
}

function buildWarnings(input: {
  truncated: boolean;
  amapUnavailable: boolean;
  cities: Array<{ name: string; opened: boolean }>;
  dayCountValue: number | null;
}): GuideWarning[] {
  const warnings: GuideWarning[] = [];
  if (input.truncated) {
    warnings.push({ code: 'truncated', message: '内容超过 8000 字，超出部分未参与解析' });
  }
  if (input.cities.length === 0) {
    warnings.push({ code: 'city_unrecognized', message: '没有识别出城市，请手动选择目的地' });
  }
  if (input.cities.some((city) => !city.opened)) {
    const names = input.cities.filter((city) => !city.opened).map((city) => city.name);
    warnings.push({
      code: 'city_not_opened',
      message: `${names.join('、')} 暂未开通，这些城市的点位无法生成行程`,
    });
  }
  if (input.amapUnavailable) {
    warnings.push({
      code: 'amap_unavailable',
      message: '地图核验暂不可用，以上为原文识别结果，可在确认时自行判断',
    });
  }
  if (input.dayCountValue === null) {
    warnings.push({ code: 'day_count_missing', message: '没有识别出天数，请在下方选择' });
  }
  return warnings;
}

/** 城市名从同城点位反查：anchor 只带 cityCode，展示用城市名 */
/**
 * 完整度评分（0–100）：决定内容列表排序与后台筛选，不影响能否入库。
 * 导入点位通常拿不到价格与图片、也没有标签，得分天然偏低，这是预期行为。
 */
function completenessOf(place: StoredGuidePlace): number {
  let score = 10; // 名称恒有
  if (place.address) score += 10;
  if (place.coordinate) score += 10;
  if (place.openHours) score += 20;
  if (!place.minutesEstimated) score += 10;
  // 图片、标签、人均价导入阶段都没有，不计分
  return Math.min(score, 100);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
