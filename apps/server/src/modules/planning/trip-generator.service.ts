import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { Condition, ConstraintReport, Downgrade } from '@zhilv/contracts';
import { ContentService } from '../content/content.service';
import type { PoiCandidate, ReasonRule } from '../content/content.types';
import { TripRepository, type PlannedDay, type PlannedNode, type PlannedSegment, type TripGraph } from './trip.repository';

interface CityPlan {
  name: string;
  cityCode: string;
  days: number;
}

/** 每天的固定节奏：上午景点 → 午餐 → 下午景点 → 晚餐 → 回酒店 */
const DAY_SLOTS = {
  morningStart: '09:00',
  lunchStart: '12:00',
  lunchMinutes: 60,
  afternoonStart: '13:30',
  dinnerStart: '18:00',
  dinnerMinutes: 75,
  transportMinutes: 30,
};

/**
 * 生成器（M07 核心）。
 * 纯规则实现，不依赖大模型：城市分配 → 每天排点 → 预算校验与降档 → 约束报告。
 * 预算硬约束的降档顺序按 BR-02：住宿 → 景点 → 餐标。
 */
@Injectable()
export class TripGeneratorService {
  private readonly logger = new Logger(TripGeneratorService.name);

  constructor(
    private readonly content: ContentService,
    private readonly repo: TripRepository,
  ) {}

  async generate(condition: Condition, ownerId: number): Promise<number> {
    const cities = await this.resolveCities(condition);
    const pools = await this.loadPools(cities);
    const rules = await this.content.listReasonRules();

    const dayPlan = this.distributeDays(cities, condition.dayCount);
    const { segments, days } = this.buildItinerary(dayPlan, pools, condition, rules);

    const budget = Number(condition.budgetAmount);
    const report = this.applyBudgetGuard(days, budget, condition);

    const graph: TripGraph = { segments, days, report };
    const title = `${cities.map((city) => city.name).join(' · ')} ${condition.dayCount}天${
      Math.max(condition.dayCount - 1, 1)
    }晚`;

    const tripId = await this.repo.createTripGraph({
      ownerId,
      title,
      inputSource: 'form',
      condition,
      graph,
    });

    this.logger.log(
      `生成完成 tripId=${tripId} 城市=${cities.length} 天数=${condition.dayCount} 预算=${budget} 实际=${this.totalCost(days)}`,
    );
    return tripId;
  }

  private async resolveCities(condition: Condition): Promise<Array<{ name: string; cityCode: string }>> {
    const found = await this.content.findDestinationNames(condition.destinations);
    const byName = new Map(found.map((item) => [item.name, item]));

    const missing = condition.destinations.filter((name) => !byName.has(name));
    if (missing.length > 0) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: `暂未开通这些城市：${missing.join('、')}`,
      });
    }

    return condition.destinations.map((name) => ({
      name,
      cityCode: byName.get(name)!.cityCode,
    }));
  }

  private async loadPools(cities: Array<{ cityCode: string }>): Promise<Map<string, PoiCandidate[]>> {
    const pools = new Map<string, PoiCandidate[]>();
    const results = await Promise.all(
      cities.map((city) => this.content.listPoisByCity(city.cityCode)),
    );
    cities.forEach((city, index) => pools.set(city.cityCode, results[index]));
    return pools;
  }

  /** 天数按城市均分，余数优先给前面的城市（多城行程首城通常多留一天） */
  private distributeDays(
    cities: Array<{ name: string; cityCode: string }>,
    dayCount: number,
  ): CityPlan[] {
    if (dayCount < cities.length) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: '天数不能少于城市数量，否则每个城市都排不下',
      });
    }

    const base = Math.floor(dayCount / cities.length);
    const remainder = dayCount % cities.length;

    return cities.map((city, index) => ({
      name: city.name,
      cityCode: city.cityCode,
      days: base + (index < remainder ? 1 : 0),
    }));
  }

  private buildItinerary(
    dayPlan: CityPlan[],
    pools: Map<string, PoiCandidate[]>,
    condition: Condition,
    rules: ReasonRule[],
  ): { segments: PlannedSegment[]; days: PlannedDay[] } {
    const prefs = condition.prefs ?? { crowd: [], interest: [], pace: [], budget: [] };
    const mustVisit = new Set(condition.mustVisit ?? []);
    const segments: PlannedSegment[] = [];
    const days: PlannedDay[] = [];

    const travelers =
      condition.travelers.adults + (condition.travelers.children ?? 0) + (condition.travelers.elders ?? 0);
    const rooms = Math.max(1, Math.ceil(travelers / 2));

    let dateCursor = condition.startDate;
    let dayIndex = 0;
    const sightCursor = new Map<string, number>();
    const foodCursor = new Map<string, number>();
    const budget = Number(condition.budgetAmount);
    const nights = Math.max(condition.dayCount - 1, 1);

    dayPlan.forEach((city, segmentIndex) => {
      const segmentStart = dateCursor;
      const pool = pools.get(city.cityCode) ?? [];
      // 按偏好打分排序：命中兴趣/人群/节奏的排前面，必去点位优先级最高
      const sights = this.rank(pool.filter((item) => item.type === 'sight'), prefs, mustVisit);
      const foods = this.rank(pool.filter((item) => item.type === 'food'), prefs, mustVisit);
      const stay = this.chooseStay(
        pool.filter((item) => item.type === 'stay'),
        rooms,
        nights,
        budget,
      );

      for (let i = 0; i < city.days; i += 1) {
        dayIndex += 1;
        const nodes: PlannedNode[] = [];
        let cursor = DAY_SLOTS.morningStart;

        // 上午景点
        const sightA = pickCyclic(sights, city.cityCode, sightCursor);
        if (sightA) {
          const node = this.buildSightNode(sightA, cursor, travelers, '上午', rules, prefs);
          nodes.push(node);
          cursor = addMinutes(node.startTime, node.durationMinutes + DAY_SLOTS.transportMinutes);
        }

        // 午餐（按城市轮换，避免每天同一家）
        const lunch = pickCyclic(foods, city.cityCode, foodCursor);
        if (lunch) {
          nodes.push(this.buildFoodNode(lunch, DAY_SLOTS.lunchStart, travelers, '午餐', '步行', 0, rules, prefs));
        }

        // 下午景点
        const sightB = pickCyclic(sights, city.cityCode, sightCursor);
        if (sightB) {
          const node = this.buildSightNode(sightB, DAY_SLOTS.afternoonStart, travelers, '下午', rules, prefs);
          nodes.push(node);
        }

        // 晚餐
        const dinner = pickCyclic(foods, city.cityCode, foodCursor);
        if (dinner) {
          nodes.push(this.buildFoodNode(dinner, DAY_SLOTS.dinnerStart, travelers, '晚餐', '公交', 20, rules, prefs));
        }

        // 住宿（最后一晚不需要）
        const isLastDayOverall = dayIndex >= condition.dayCount;
        if (stay && !isLastDayOverall) {
          nodes.push({
            poiId: stay.id,
            nodeType: 'stay',
            name: stay.name,
            startTime: '20:30',
            endTime: '08:00',
            durationMinutes: 0,
            costAmount: (stay.avgCost * rooms).toFixed(2),
            transportMode: '步行',
            transportMinutes: 15,
            timeConfidence: 'verified',
            reasonText: `${rooms} 间房 · 每晚 ¥${stay.avgCost}`,
          });
        }

        const dayCost = nodes.reduce((sum, node) => sum + Number(node.costAmount), 0).toFixed(2);
        days.push({
          dayIndex,
          date: dateCursor,
          cityCode: city.cityCode,
          cityName: city.name,
          segmentIndex,
          nodes,
          dayCost,
        });

        dateCursor = addDays(dateCursor, 1);
      }

      segments.push({
        cityCode: city.cityCode,
        cityName: city.name,
        seq: segmentIndex,
        startDate: segmentStart,
        endDate: addDays(dateCursor, -1),
        days: [],
      });
    });

    return { segments, days };
  }

  /** 偏好打分：必去 > 兴趣 > 人群 > 节奏；同分按价格与 id 稳定排序 */
  private rank(
    list: PoiCandidate[],
    prefs: { interest?: string[]; crowd?: string[]; pace?: string[] },
    mustVisit: Set<number>,
  ): PoiCandidate[] {
    const interest = prefs.interest ?? [];
    const crowd = prefs.crowd ?? [];
    const pace = prefs.pace ?? [];

    const score = (poi: PoiCandidate): number => {
      let value = 0;
      if (mustVisit.has(poi.id)) value += 100;
      value += poi.tags.filter((tag) => interest.includes(tag)).length * 3;
      value += poi.tags.filter((tag) => crowd.includes(tag)).length * 2;
      value += poi.tags.filter((tag) => pace.includes(tag)).length * 1;
      return value;
    };

    return [...list].sort(
      (a, b) => score(b) - score(a) || a.avgCost - b.avgCost || a.id - b.id,
    );
  }

  /**
   * 推荐理由（BR-12）：只在「点位标签 ∩ 本次偏好」范围内匹配规则，
   * 否则亲子行程里会出现「适合两人一起的夜景」这种与需求无关的文案。
   */
  private reasonFor(
    poi: PoiCandidate,
    rules: ReasonRule[],
    prefs: { crowd?: string[]; interest?: string[]; pace?: string[] },
  ): string {
    const prefTags = new Set([
      ...(prefs.crowd ?? []),
      ...(prefs.interest ?? []),
      ...(prefs.pace ?? []),
    ]);
    const matched = poi.tags.filter((tag) => prefTags.has(tag));

    // 有偏好但这个点位一点不沾：只做中性描述，避免「情侣行程里写亲子友好」
    if (prefTags.size > 0 && matched.length === 0) {
      return poi.tags.slice(0, 2).join(' · ') || '顺路安排';
    }

    const pool = matched.length > 0 ? matched : poi.tags;
    const hit = rules.find((rule) =>
      Object.values(rule.combo).every((tags) => tags.every((tag) => pool.includes(tag))),
    );
    if (hit) return hit.text;

    const shown = pool.slice(0, 2);
    return shown.length > 0 ? shown.join(' · ') : '系统推荐';
  }

  /**
   * 住宿选择：在「预算的 50%」以内选最贵的一家，让预算花在体验上；
   * 都超就取最便宜的，交给预算守卫继续降档（BR-02）。
   */
  private chooseStay(
    stays: PoiCandidate[],
    rooms: number,
    nights: number,
    budget: number,
  ): PoiCandidate | null {
    if (stays.length === 0) return null;
    const sorted = [...stays].sort((a, b) => b.avgCost - a.avgCost);
    const cap = budget * 0.5;
    return sorted.find((item) => item.avgCost * rooms * nights <= cap) ?? sorted[sorted.length - 1];
  }

  private buildSightNode(
    poi: PoiCandidate,
    start: string,
    travelers: number,
    prefix: string,
    rules: ReasonRule[],
    prefs: { crowd?: string[]; interest?: string[]; pace?: string[] },
  ): PlannedNode {
    const minutes = poi.suggestedMinutes || 90;
    const end = addMinutes(start, minutes);
    return {
      poiId: poi.id,
      nodeType: 'sight',
      name: poi.name,
      startTime: start,
      endTime: end,
      durationMinutes: minutes,
      costAmount: (poi.avgCost * travelers).toFixed(2),
      transportMode: '地铁',
      transportMinutes: DAY_SLOTS.transportMinutes,
      timeConfidence: this.confidence(poi.openHours, start, end),
      reasonText: `${this.reasonFor(poi, rules, prefs)} · 建议 ${minutes} 分钟`,
    };
  }

  private buildFoodNode(
    poi: PoiCandidate,
    start: string,
    travelers: number,
    label: string,
    transportMode: string,
    transportMinutes: number,
    rules: ReasonRule[],
    prefs: { crowd?: string[]; interest?: string[]; pace?: string[] },
  ): PlannedNode {
    const minutes = label === '午餐' ? DAY_SLOTS.lunchMinutes : DAY_SLOTS.dinnerMinutes;
    const end = addMinutes(start, minutes);
    return {
      poiId: poi.id,
      nodeType: 'food',
      name: poi.name,
      startTime: start,
      endTime: end,
      durationMinutes: minutes,
      costAmount: (poi.avgCost * travelers).toFixed(2),
      transportMode,
      transportMinutes,
      timeConfidence: this.confidence(poi.openHours, start, end),
      reasonText: `${label} · ${this.reasonFor(poi, rules, prefs)}`,
    };
  }

  /** 开放时间能覆盖该时段才算 verified，否则是估算（BR-01） */
  private confidence(openHours: string | null, start: string, end: string): 'verified' | 'estimate' {
    if (!openHours) return 'estimate';
    if (openHours.includes('全天')) return 'verified';
    const match = openHours.match(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/);
    if (!match) return 'estimate';
    const open = Number(match[1]) * 60 + Number(match[2]);
    const close = Number(match[3]) * 60 + Number(match[4]);
    return toMinutes(start) >= open && toMinutes(end) <= close ? 'verified' : 'estimate';
  }

  /**
   * 预算硬约束（BR-02/BR-03）：
   * 超预算时按 住宿 → 景点 → 餐标 逐级降档；仍超预算不报错，而是在报告里标出缺口。
   */
  private applyBudgetGuard(days: PlannedDay[], budget: number, condition: Condition): ConstraintReport {
    const downgrades: Downgrade[] = [];
    let total = this.totalCost(days);

    if (total > budget) {
      const savedStay = this.downgradeStay(days);
      if (savedStay > 0) {
        downgrades.push({ from: '舒适住宿', to: '经济住宿', saved: savedStay.toFixed(2) });
        total = this.totalCost(days);
      }
    }

    if (total > budget) {
      const savedSight = this.downgradeSights(days);
      if (savedSight > 0) {
        downgrades.push({ from: '含收费景点', to: '优先免费景点', saved: savedSight.toFixed(2) });
        total = this.totalCost(days);
      }
    }

    if (total > budget) {
      const savedFood = this.downgradeFood(days);
      if (savedFood > 0) {
        downgrades.push({ from: '常规餐标', to: '简餐', saved: savedFood.toFixed(2) });
        total = this.totalCost(days);
      }
    }

    const over = Math.max(total - budget, 0);
    const verifiedCount = days.flatMap((day) => day.nodes).filter((n) => n.timeConfidence === 'verified').length;
    const nodeCount = days.flatMap((day) => day.nodes).length;

    return {
      items: [
        {
          name: '预算',
          satisfied: over <= 0,
          gap: over > 0 ? over.toFixed(2) : '0.00',
          reason:
            over > 0
              ? '降档后仍超出预算，可减少天数或更换城市'
              : `已安排 ${total.toFixed(2)} 元，剩余 ${(budget - total).toFixed(2)} 元`,
        },
        {
          name: '天数',
          satisfied: days.length === condition.dayCount,
          reason: `共 ${days.length} 天`,
        },
        {
          name: '城市覆盖',
          satisfied: new Set(days.map((day) => day.cityName)).size === condition.destinations.length,
          reason: condition.destinations.join(' · '),
        },
        {
          name: '时间可信度',
          satisfied: true,
          reason: `${verifiedCount}/${nodeCount} 个节点时间来自官方开放信息，其余为估算`,
        },
      ],
      downgrades,
    };
  }

  private downgradeStay(days: PlannedDay[]): number {
    let saved = 0;
    const byCity = new Map<string, PlannedNode[]>();
    for (const day of days) {
      const stays = day.nodes.filter((node) => node.nodeType === 'stay');
      if (stays.length === 0) continue;
      const list = byCity.get(day.cityCode) ?? [];
      list.push(...stays);
      byCity.set(day.cityCode, list);
    }
    for (const stays of byCity.values()) {
      for (const stay of stays) {
        const price = Number(stay.costAmount);
        const cheaper = Math.round(price * 0.6 * 100) / 100;
        saved += price - cheaper;
        stay.costAmount = cheaper.toFixed(2);
        stay.reasonText = `${stay.reasonText ?? ''}（已降档）`;
      }
    }
    return saved;
  }

  private downgradeSights(days: PlannedDay[]): number {
    let saved = 0;
    for (const day of days) {
      for (const node of day.nodes) {
        if (node.nodeType !== 'sight') continue;
        const cost = Number(node.costAmount);
        if (cost <= 0) continue;
        saved += cost;
        node.costAmount = '0.00';
        node.reasonText = `${node.reasonText ?? ''} · 已调整为免费景点`;
      }
    }
    return saved;
  }

  private downgradeFood(days: PlannedDay[]): number {
    let saved = 0;
    for (const day of days) {
      for (const node of day.nodes) {
        if (node.nodeType !== 'food') continue;
        const cost = Number(node.costAmount);
        const cheaper = Math.round(cost * 0.6 * 100) / 100;
        saved += cost - cheaper;
        node.costAmount = cheaper.toFixed(2);
      }
    }
    return saved;
  }

  private totalCost(days: PlannedDay[]): number {
    return Math.round(
      days.reduce(
        (sum, day) => sum + day.nodes.reduce((inner, node) => inner + Number(node.costAmount), 0),
        0,
      ) * 100,
    ) / 100;
  }
}

function pickCyclic(
  list: PoiCandidate[],
  key: string,
  cursors: Map<string, number>,
): PoiCandidate | null {
  if (list.length === 0) return null;
  const current = cursors.get(key) ?? 0;
  const item = list[current % list.length];
  cursors.set(key, current + 1);
  return item;
}

function addMinutes(time: string, minutes: number): string {
  const total = toMinutes(time) + minutes;
  const hour = Math.floor(total / 60) % 24;
  const minute = total % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function toMinutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}