import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { AnchorPlace, Condition, ConstraintItem, ConstraintReport } from '@zhilv/contracts';
import { ContentService } from '../content/content.service';
import type { PoiCandidate, ReasonRule } from '../content/content.types';
import { TransportService, haversine, type LatLng } from '../../shared/map/transport.service';
import { billingKmOf, calcTransportCost, money, routeKmFromMinutes } from './budget.config';
import {
  TripRepository,
  type PlannedDay,
  type PlannedNode,
  type PlannedSegment,
  type TripGraph,
} from './trip.repository';

interface CityPlan {
  name: string;
  cityCode: string;
  days: number;
}

interface Dimensions {
  travelers: number;
  rooms: number;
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
  stayStart: '20:30',
  stayEnd: '08:00',
  stayTransportMinutes: 15,
};

/** 一天最多排入的时间轴锚点数：再多就挤不进 09:00–18:00 的可用时段 */
const MAX_ANCHORS_PER_DAY = 4;
/** 一天最多两顿餐饮锚点（午餐 + 晚餐），否则连续几家餐厅会把景点名额吃光 */
const MAX_FOOD_ANCHORS_PER_DAY = 2;
/** 锚点少于此值时从内容库补 1 个景点，避免时间轴太空 */
const MIN_ANCHORS_BEFORE_FILL = 2;
/** 补位景点必须在 19:00 前能开始，否则会把晚餐与住宿挤到深夜 */
const FILL_DEADLINE_MINUTES = 19 * 60;
/** 早于 14:00 的餐饮锚点算午餐，之后的算晚餐（避免一天两顿午餐，§9.3） */
const LUNCH_SLOT_END_MINUTES = 14 * 60;
/** 景点串排遇到正餐时段时跳到的复开工夫，避免出现「景点排在晚饭后」 */
const AFTERNOON_RESUME = '13:30';
const EVENING_RESUME = '19:00';
/** 攻略锚点的品类默认时长与人均费用（§9.4）；住宿不猜房价，交给住宿节点 */
const ANCHOR_DEFAULT_MINUTES: Record<AnchorPlace['type'], number> = {
  sight: 90,
  food: 60,
  stay: 60,
};
const ANCHOR_DEFAULT_COST: Record<AnchorPlace['type'], number> = {
  sight: 50,
  food: 80,
  stay: 0,
};
/** 锚点无坐标时交通固定「步行 15 分钟」（§9.4） */
const ANCHOR_PLACEHOLDER_LEG_MINUTES = 15;

interface AnchorPlan {
  /** 全局天序号 → 当天时间轴锚点 */
  timeline: Map<number, AnchorPlace[]>;
  /** 全局天序号 → 当天住宿锚点 */
  stay: Map<number, AnchorPlace>;
}

interface AnchorOutcome {
  total: number;
  scheduled: number;
  unscheduled: AnchorPlace[];
}

interface Itinerary {
  segments: PlannedSegment[];
  days: PlannedDay[];
  dimensions: Dimensions;
  anchors: AnchorOutcome;
}

/** 一天排程过程中共享的上下文 */
interface BuildState {
  prefs: { crowd?: string[]; interest?: string[]; pace?: string[]; budget?: string[] };
  mustVisit: Set<number>;
  rules: ReasonRule[];
  dimensions: Dimensions;
  /** 真正产出了节点的攻略锚点；未能排入 = 全部锚点减去它 */
  placed: Set<AnchorPlace>;
  sightCursor: Map<string, number>;
  foodCursor: Map<string, number>;
}

/**
 * 生成器（M07 核心）。
 * 纯规则实现，不依赖大模型：城市分配 → 锚点归天 → 每天排点 → 交通费用 → 约束报告。
 *
 * D11：生成阶段不再自动降档（住宿 → 景点 → 餐标），只排出「最完整的方案 + 如实报告超支」，
 * 降档改由用户在方案页勾选预算调整建议后执行（见 BudgetAdvisorService）。
 */
@Injectable()
export class TripGeneratorService {
  private readonly logger = new Logger(TripGeneratorService.name);

  constructor(
    private readonly transport: TransportService,
    private readonly content: ContentService,
    private readonly repo: TripRepository,
  ) {}

  async generate(
    condition: Condition,
    ownerId: number,
    inputSource: 'form' | 'chat' | 'import' = 'form',
  ): Promise<number> {
    const cities = await this.resolveCities(condition);
    const pools = await this.loadPools(cities);
    const rules = await this.content.listReasonRules();

    const dayPlan = this.distributeDays(cities, condition.dayCount);
    const itinerary = this.buildItinerary(dayPlan, pools, condition, rules);

    // 排程顺序定稿后再校正交通：本地直线估算保证生成不变慢，高德可用时再精修
    this.alignLegs(itinerary.days, pools);
    await this.refineTransports(itinerary.days, pools);
    for (const day of itinerary.days) this.reflowDay(day);
    this.applyTransportCosts(itinerary.days, pools, itinerary.dimensions.travelers);
    this.refreshDayCosts(itinerary.days);

    const budget = Number(condition.budgetAmount);
    const report = this.buildReport(itinerary.days, budget, condition, itinerary.anchors);

    const graph: TripGraph = { segments: itinerary.segments, days: itinerary.days, report };
    const title = `${cities.map((city) => city.name).join(' · ')} ${condition.dayCount}天${
      Math.max(condition.dayCount - 1, 1)
    }晚`;

    const tripId = await this.repo.createTripGraph({
      ownerId,
      title,
      inputSource,
      condition,
      graph,
    });

    // 攻略导入来源：回填关联关系，便于后续复盘「这份攻略生成了哪个行程」
    if (condition.guideImportId) {
      try {
        await this.repo.linkGuideImport(condition.guideImportId, tripId);
      } catch (error) {
        this.logger.warn(
          `回填攻略导入关联失败 import=${condition.guideImportId} trip=${tripId}: ${(error as Error).message}`,
        );
      }
    }

    this.logger.log(
      `生成完成 tripId=${tripId} 城市=${cities.length} 天数=${condition.dayCount} 预算=${budget} ` +
        `实际=${this.totalCost(itinerary.days)} 锚点=${itinerary.anchors.scheduled}/${itinerary.anchors.total}`,
    );
    return tripId;
  }

  /**
   * 校正各节点与前一节点之间的交通耗时。
   * 总预算 12 秒：超时或失败就保留直线估算，绝不因为外部接口拖垮生成。
   */
  private async refineTransports(
    days: PlannedDay[],
    pools: Map<string, PoiCandidate[]>,
  ): Promise<void> {
    if (!this.transport.amapConfigured) return;

    const pointOf = this.pointsOf(pools);
    const deadline = Date.now() + 12_000;
    let refined = 0;
    let failed = 0;

    for (const day of days) {
      for (let i = 1; i < day.nodes.length; i += 1) {
        const node = day.nodes[i];
        const prev = day.nodes[i - 1];
        if (node.poiId === null || prev.poiId === null) continue;

        const from = pointOf.get(prev.poiId);
        const to = pointOf.get(node.poiId);
        if (!from || !to) continue;

        if (Date.now() > deadline) {
          failed += 1;
          continue;
        }

        try {
          const estimate = await this.transport.refine(
            from,
            to,
            node.transportMode ?? '地铁',
            day.cityName,
          );
          if (estimate) {
            node.transportMode = estimate.mode;
            node.transportMinutes = estimate.minutes;
            refined += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }
    }

    if (refined > 0 || failed > 0) {
      this.logger.log(`交通耗时校正：成功 ${refined} 段，保留估算 ${failed} 段`);
    }
  }

  /**
   * 排程顺序定稿后，按「当天实际相邻关系」重算直线交通。
   * 排程时先按锚点顺序算过一遍，但午餐/补位景点插入后相邻关系会变，必须对齐。
   * 只在两端都有坐标时覆盖，未核实锚点保留「步行 15 分钟」的占位口径。
   */
  private alignLegs(days: PlannedDay[], pools: Map<string, PoiCandidate[]>): void {
    const pointOf = this.pointsOf(pools);
    let carryOver: LatLng | null = null;

    for (const day of days) {
      let from: LatLng | null = carryOver;
      for (const node of day.nodes) {
        const to = node.poiId === null ? null : pointOf.get(node.poiId) ?? null;
        if (node.nodeType === 'stay') {
          node.transportMode = '步行';
          node.transportMinutes = DAY_SLOTS.stayTransportMinutes;
        } else if (from !== null && to !== null) {
          const estimate = this.transport.estimateLocal(from, to);
          if (estimate) {
            node.transportMode = estimate.mode;
            node.transportMinutes = estimate.minutes;
          }
        }
        if (to !== null) from = to;
      }
      const stay = day.nodes.find((node) => node.nodeType === 'stay');
      carryOver = stay && stay.poiId !== null ? pointOf.get(stay.poiId) ?? null : carryOver;
    }
  }

  /**
   * 按各节点交通耗时重排当天时间轴。
   * 规则：到达时间不早于原定时刻（午餐/晚餐/住宿仍锚在固有时间段），
   * 到得太晚就顺延，并同步更新结束时间。锚点的名义时刻只会被推后，不会被提前。
   */
  private reflowDay(day: PlannedDay): void {
    let cursor = -1;

    for (const node of day.nodes) {
      // 住宿固定晚间时段，不参与顺延
      if (node.nodeType === 'stay') continue;

      const nominal = toMinutes(node.startTime);
      const start = cursor < 0 ? nominal : Math.max(nominal, cursor + (node.transportMinutes ?? 0));
      const end = start + node.durationMinutes;

      node.startTime = toClock(start);
      node.endTime = toClock(end);
      cursor = end;
    }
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
  ): Itinerary {
    const prefs = condition.prefs ?? { crowd: [], interest: [], pace: [], budget: [] };
    const anchorPlaces = condition.anchorPlaces ?? [];
    const dimensions = this.dimensionsOf(condition);

    // §9.7：mustVisit 统一并入，锚点即必去，rank 只维护一套优先级
    const mustVisit = new Set<number>([
      ...(condition.mustVisit ?? []),
      ...anchorPlaces
        .map((anchor) => anchor.poiId)
        .filter((poiId): poiId is number => poiId !== null),
    ]);

    const anchorPlan = this.planAnchors(dayPlan, anchorPlaces);
    const state: BuildState = {
      prefs,
      mustVisit,
      rules,
      dimensions,
      placed: new Set<AnchorPlace>(),
      sightCursor: new Map(),
      foodCursor: new Map(),
    };

    const segments: PlannedSegment[] = [];
    const days: PlannedDay[] = [];
    const budget = Number(condition.budgetAmount);
    const nights = Math.max(condition.dayCount - 1, 1);

    let dateCursor = condition.startDate;
    let dayIndex = 0;

    dayPlan.forEach((city, segmentIndex) => {
      const segmentStart = dateCursor;
      const pool = pools.get(city.cityCode) ?? [];
      const stays = pool.filter((item) => item.type === 'stay');
      const systemStay = this.chooseStay(stays, dimensions.rooms, nights, budget);

      for (let i = 0; i < city.days; i += 1) {
        dayIndex += 1;
        const stayAnchor = anchorPlan.stay.get(dayIndex) ?? null;
        const stayAnchorPoi =
          stayAnchor && stayAnchor.poiId !== null
            ? stays.find((item) => item.id === stayAnchor.poiId) ?? null
            : null;

        days.push(
          this.buildDay({
            state,
            city,
            dayIndex,
            segmentIndex,
            date: dateCursor,
            pool,
            systemStay,
            anchors: anchorPlan.timeline.get(dayIndex) ?? [],
            stayAnchor,
            stayAnchorPoi,
            isLastDay: dayIndex >= condition.dayCount,
          }),
        );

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

    const unscheduled = anchorPlaces.filter((anchor) => !state.placed.has(anchor));
    return {
      segments,
      days,
      dimensions,
      anchors: {
        total: anchorPlaces.length,
        scheduled: anchorPlaces.length - unscheduled.length,
        unscheduled,
      },
    };
  }

  /**
   * 归天算法（§9.2）：
   *  1) dayIndex 命中本段某一天 → 直接归位；
   *  2) 其余按 orderIndex 顺序填进最早还有空位的天；
   *  3) 本段排不下 → 不硬塞（塞进去只会得到一条 16 小时的假行程），
   *     由调用方按「未排入」如实写进约束报告。
   * 住宿锚点不占时间轴名额，只决定当晚住哪，所以单独成表。
   */
  private planAnchors(dayPlan: CityPlan[], anchors: AnchorPlace[]): AnchorPlan {
    const plan: AnchorPlan = { timeline: new Map(), stay: new Map() };
    if (anchors.length === 0) return plan;

    const knownCities = new Set(dayPlan.map((city) => city.cityCode));

    let segStart = 1;
    for (const city of dayPlan) {
      const segEnd = segStart + city.days - 1;
      const cityAnchors = anchors
        .filter((anchor) => knownCities.has(anchor.cityCode) && anchor.cityCode === city.cityCode)
        .sort((a, b) => a.orderIndex - b.orderIndex);
      const assigned = new Set<AnchorPlace>();

      // ① 攻略写明第几天且这天属于本城市段 → 归位
      for (const anchor of cityAnchors) {
        if (anchor.dayIndex === null) continue;
        if (anchor.dayIndex < segStart || anchor.dayIndex > segEnd) continue;

        if (anchor.type === 'stay') {
          if (plan.stay.has(anchor.dayIndex)) continue;
          plan.stay.set(anchor.dayIndex, anchor);
          assigned.add(anchor);
          continue;
        }

        const list = plan.timeline.get(anchor.dayIndex) ?? [];
        if (!this.canAcceptAnchor(list, anchor)) continue;
        list.push(anchor);
        plan.timeline.set(anchor.dayIndex, list);
        assigned.add(anchor);
      }

      // ② 其余按攻略顺序填充
      let dayCursor = segStart;
      for (const anchor of cityAnchors) {
        if (assigned.has(anchor)) continue;

        if (anchor.type === 'stay') {
          const target = this.firstDayWithoutStay(plan, segStart, segEnd);
          if (target !== null) plan.stay.set(target, anchor);
          continue;
        }

        while (dayCursor <= segEnd && !this.canAcceptAnchor(plan.timeline.get(dayCursor) ?? [], anchor)) {
          dayCursor += 1;
        }

        // 容量溢出：不硬塞进时间轴（排进去只会得到一个 16 小时的假行程），
        // 由调用方按「未排入」如实写进约束报告。
        if (dayCursor > segEnd) break;

        const list = plan.timeline.get(dayCursor) ?? [];
        list.push(anchor);
        plan.timeline.set(dayCursor, list);
      }

      segStart = segEnd + 1;
    }

    return plan;
  }

  /** 当天还能不能再收这个锚点：总名额与餐饮名额都要守住 */
  private canAcceptAnchor(list: AnchorPlace[], anchor: AnchorPlace): boolean {
    if (list.length >= MAX_ANCHORS_PER_DAY) return false;
    if (anchor.type !== 'food') return true;
    return list.filter((item) => item.type === 'food').length < MAX_FOOD_ANCHORS_PER_DAY;
  }

  private firstDayWithoutStay(plan: AnchorPlan, segStart: number, segEnd: number): number | null {
    for (let day = segStart; day <= segEnd; day += 1) {
      if (!plan.stay.has(day)) return day;
    }
    return null;
  }

  private buildDay(input: {
    state: BuildState;
    city: CityPlan;
    dayIndex: number;
    segmentIndex: number;
    date: string;
    pool: PoiCandidate[];
    systemStay: PoiCandidate | null;
    anchors: AnchorPlace[];
    stayAnchor: AnchorPlace | null;
    stayAnchorPoi: PoiCandidate | null;
    isLastDay: boolean;
  }): PlannedDay {
    const { state, city } = input;
    const travelers = state.dimensions.travelers;
    const poiById = new Map(input.pool.map((poi) => [poi.id, poi] as const));
    const sights = this.rank(
      input.pool.filter((item) => item.type === 'sight'),
      state.prefs,
      state.mustVisit,
    );
    const foods = this.rank(
      input.pool.filter((item) => item.type === 'food'),
      state.prefs,
      state.mustVisit,
    );

    const nodes =
      input.anchors.length === 0
        ? this.buildSystemDay({ state, city, sights, foods, travelers })
        : this.buildAnchorDay({
            state,
            city,
            sights,
            foods,
            poiById,
            travelers,
            anchors: input.anchors,
          });

    if (!input.isLastDay) {
      const stayNode = this.buildStayNode({
        stayAnchor: input.stayAnchor,
        anchorPoi: input.stayAnchorPoi,
        systemStay: input.systemStay,
        rooms: state.dimensions.rooms,
      });
      if (stayNode) {
        nodes.push(stayNode);
        if (input.stayAnchor) state.placed.add(input.stayAnchor);
      }
    }
    // 最后一晚不排住宿：攻略给的住宿锚点自然排不进去，会由「未排入」统计如实反映

    return {
      dayIndex: input.dayIndex,
      date: input.date,
      cityCode: city.cityCode,
      cityName: city.name,
      segmentIndex: input.segmentIndex,
      nodes,
      // 交通费用在 applyTransportCosts 之后由 refreshDayCosts 统一刷新
      dayCost: money(nodes.reduce((sum, node) => sum + Number(node.costAmount), 0)),
    };
  }

  /** 无锚点的一天：沿用原有固定节奏（上午景点 → 午餐 → 下午景点 → 晚餐） */
  private buildSystemDay(input: {
    state: BuildState;
    city: CityPlan;
    sights: PoiCandidate[];
    foods: PoiCandidate[];
    travelers: number;
  }): PlannedNode[] {
    const { state, city, sights, foods, travelers } = input;
    const nodes: PlannedNode[] = [];
    let prevPoint: LatLng | null = null;

    const sightA = pickCyclic(sights, city.cityCode, state.sightCursor);
    if (sightA) {
      nodes.push(
        this.buildSightNode(
          sightA,
          DAY_SLOTS.morningStart,
          travelers,
          state.rules,
          state.prefs,
          // 一天的第一站是从酒店出发，原逻辑固定按地铁 30 分钟估算，保持一致
          this.legFrom(null, this.pointOf(sightA), DAY_SLOTS.transportMinutes, '地铁'),
        ),
      );
      prevPoint = this.pointOf(sightA);
    }

    const lunch = pickCyclic(foods, city.cityCode, state.foodCursor);
    if (lunch) {
      const leg = this.legFrom(prevPoint, this.pointOf(lunch), 15);
      nodes.push(
        this.buildFoodNode(lunch, DAY_SLOTS.lunchStart, travelers, '午餐', leg, state.rules, state.prefs),
      );
      prevPoint = this.pointOf(lunch) ?? prevPoint;
    }

    const sightB = pickCyclic(sights, city.cityCode, state.sightCursor);
    if (sightB) {
      const leg = this.legFrom(prevPoint, this.pointOf(sightB), DAY_SLOTS.transportMinutes);
      nodes.push(
        this.buildSightNode(sightB, DAY_SLOTS.afternoonStart, travelers, state.rules, state.prefs, leg),
      );
      prevPoint = this.pointOf(sightB) ?? prevPoint;
    }

    const dinner = pickCyclic(foods, city.cityCode, state.foodCursor);
    if (dinner) {
      const leg = this.legFrom(prevPoint, this.pointOf(dinner), 20);
      nodes.push(
        this.buildFoodNode(dinner, DAY_SLOTS.dinnerStart, travelers, '晚餐', leg, state.rules, state.prefs),
      );
    }

    return nodes;
  }

  /**
   * 有锚点的一天（§9.3）：
   * 锚点按攻略顺序从 09:00 顺排 → 无餐饮锚点才插系统午/晚餐 → 锚点不足 2 个时补 1 个景点。
   * 节点先按名义时刻排序，再交给 reflowDay 处理顺延，保证列表顺序就是时间顺序。
   */
  private buildAnchorDay(input: {
    state: BuildState;
    city: CityPlan;
    sights: PoiCandidate[];
    foods: PoiCandidate[];
    poiById: Map<number, PoiCandidate>;
    travelers: number;
    anchors: AnchorPlace[];
  }): PlannedNode[] {
    const { state, city, foods, poiById, travelers } = input;
    const timed: PlannedNode[] = [];
    let cursor = DAY_SLOTS.morningStart;
    let prevPoint: LatLng | null = null;
    let scheduled = 0;
    let foodPlaced = 0;

    // 当天锚点已经占用的点位：系统补位不能再来一遍，否则同一天会出现两个同样的地点
    const reserved = new Set<number>(
      input.anchors
        .map((anchor) => anchor.poiId)
        .filter((poiId): poiId is number => poiId !== null),
    );

    const ordered = [...input.anchors].sort((a, b) => a.orderIndex - b.orderIndex);

    const place = (anchor: AnchorPlace, start: string): void => {
      const poi = anchor.poiId === null ? null : poiById.get(anchor.poiId) ?? null;
      const node = this.buildAnchorNode({
        anchor,
        start,
        travelers,
        prevPoint,
        poi,
        rules: state.rules,
        prefs: state.prefs,
      });
      timed.push(node);
      scheduled += 1;
      state.placed.add(anchor);
      // 餐饮锚点固定在餐段，不推进景点串行的游标
      if (anchor.type !== 'food') cursor = addMinutes(node.startTime, node.durationMinutes);
      if (poi) prevPoint = this.pointOf(poi) ?? prevPoint;
    };

    // ① 景点/住宿锚点先按顺序串排：跨过午餐与晚餐时段，避免景点被挤到晚饭之后
    for (const anchor of ordered.filter((item) => item.type !== 'food')) {
      const minutes = toMinutes(cursor);
      if (minutes >= toMinutes(DAY_SLOTS.lunchStart) && minutes < toMinutes(AFTERNOON_RESUME)) {
        cursor = AFTERNOON_RESUME;
      } else if (minutes >= toMinutes(DAY_SLOTS.dinnerStart) && minutes < toMinutes(EVENING_RESUME)) {
        cursor = EVENING_RESUME;
      }
      place(anchor, cursor);
    }

    // ② 餐饮锚点再填进午餐/晚餐：一天只有两个餐段，占满的算「未能排入」
    const mealSlots = new Set<'lunch' | 'dinner'>();
    for (const anchor of ordered.filter((item) => item.type === 'food').slice(0, MAX_FOOD_ANCHORS_PER_DAY)) {
      const preferred = toMinutes(cursor) < LUNCH_SLOT_END_MINUTES ? 'lunch' : 'dinner';
      const fallback = preferred === 'lunch' ? 'dinner' : 'lunch';
      const slot = !mealSlots.has(preferred) ? preferred : !mealSlots.has(fallback) ? fallback : null;
      if (!slot) continue;

      mealSlots.add(slot);
      foodPlaced += 1;
      place(anchor, slot === 'lunch' ? DAY_SLOTS.lunchStart : DAY_SLOTS.dinnerStart);
    }

    if (foodPlaced === 0) {
      const lunch = pickCyclicExcluding(foods, city.cityCode, state.foodCursor, reserved);
      if (lunch) {
        const leg = this.legFrom(prevPoint, this.pointOf(lunch), 15);
        timed.push(
          this.buildFoodNode(lunch, DAY_SLOTS.lunchStart, travelers, '午餐', leg, state.rules, state.prefs),
        );
        reserved.add(lunch.id);
        prevPoint = this.pointOf(lunch) ?? prevPoint;
      }

      const dinner = pickCyclicExcluding(foods, city.cityCode, state.foodCursor, reserved);
      if (dinner) {
        const leg = this.legFrom(prevPoint, this.pointOf(dinner), 20);
        timed.push(
          this.buildFoodNode(dinner, DAY_SLOTS.dinnerStart, travelers, '晚餐', leg, state.rules, state.prefs),
        );
        reserved.add(dinner.id);
        prevPoint = this.pointOf(dinner) ?? prevPoint;
      }
    }

    if (scheduled < MIN_ANCHORS_BEFORE_FILL && toMinutes(cursor) + 90 <= FILL_DEADLINE_MINUTES) {
      const fill = pickCyclicExcluding(input.sights, city.cityCode, state.sightCursor, reserved);
      if (fill) {
        timed.push(
          this.buildSightNode(
            fill,
            cursor,
            travelers,
            state.rules,
            state.prefs,
            this.legFrom(prevPoint, this.pointOf(fill), DAY_SLOTS.transportMinutes),
          ),
        );
      }
    }

    timed.sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    return timed;
  }

  /** 攻略锚点节点（§9.4）：一律估算，未核实标 pending，不编造推荐理由 */
  private buildAnchorNode(input: {
    anchor: AnchorPlace;
    start: string;
    travelers: number;
    prevPoint: LatLng | null;
    poi: PoiCandidate | null;
    rules: ReasonRule[];
    prefs: { crowd?: string[]; interest?: string[]; pace?: string[] };
  }): PlannedNode {
    const { anchor, poi } = input;
    const minutes = anchor.suggestedMinutes ?? ANCHOR_DEFAULT_MINUTES[anchor.type];
    const perPerson =
      anchor.estimatedCost === null ? ANCHOR_DEFAULT_COST[anchor.type] : Number(anchor.estimatedCost);
    const leg = this.anchorLeg(input.prevPoint, poi);

    return {
      poiId: anchor.poiId,
      nodeType: anchor.type,
      name: anchor.name,
      startTime: input.start,
      endTime: addMinutes(input.start, minutes),
      durationMinutes: minutes,
      costAmount: money(perPerson * input.travelers),
      transportCost: money(0),
      transportMode: leg.mode,
      transportMinutes: leg.minutes,
      // 攻略只给点位与顺序，时刻是推算的（BR-01）
      timeConfidence: 'estimate',
      reasonText:
        poi !== null && anchor.verified
          ? `${this.reasonFor(poi, input.rules, input.prefs)} · 建议 ${minutes} 分钟`
          : null,
      sourceType: 'guide',
      isPendingInfo: !anchor.verified,
    };
  }

  /** 攻略锚点没有坐标时不猜换乘方式，固定步行 15 分钟（§9.4） */
  private anchorLeg(prevPoint: LatLng | null, poi: PoiCandidate | null): { mode: string; minutes: number } {
    if (poi === null) return { mode: '步行', minutes: ANCHOR_PLACEHOLDER_LEG_MINUTES };
    const point = this.pointOf(poi);
    if (point === null) return { mode: '步行', minutes: ANCHOR_PLACEHOLDER_LEG_MINUTES };
    return this.legFrom(prevPoint, point, ANCHOR_PLACEHOLDER_LEG_MINUTES);
  }

  /**
   * 住宿节点：攻略住宿锚点优先（核验通过则用该房源价位），未核实只占位不猜房价；
   * 没有住宿锚点时沿用系统选择（最后一晚由调用方跳过）。
   */
  private buildStayNode(input: {
    stayAnchor: AnchorPlace | null;
    anchorPoi: PoiCandidate | null;
    systemStay: PoiCandidate | null;
    rooms: number;
  }): PlannedNode | null {
    const base = {
      startTime: DAY_SLOTS.stayStart,
      endTime: DAY_SLOTS.stayEnd,
      durationMinutes: 0,
      transportCost: money(0),
      transportMode: '步行',
      transportMinutes: DAY_SLOTS.stayTransportMinutes,
    } as const;

    if (input.stayAnchor !== null) {
      if (input.anchorPoi !== null) {
        return {
          ...base,
          poiId: input.anchorPoi.id,
          nodeType: 'stay',
          name: input.anchorPoi.name,
          costAmount: money(input.anchorPoi.avgCost * input.rooms),
          timeConfidence: 'verified',
          reasonText: `${input.rooms} 间房 · 每晚 ¥${money(input.anchorPoi.avgCost)} · 来自攻略`,
          sourceType: 'guide',
          isPendingInfo: false,
        };
      }

      return {
        ...base,
        poiId: null,
        nodeType: 'stay',
        name: input.stayAnchor.name,
        costAmount: money(0),
        timeConfidence: 'estimate',
        reasonText: '来自攻略的住宿点位未核实，房价待补全',
        sourceType: 'guide',
        isPendingInfo: true,
      };
    }

    if (input.systemStay === null) return null;
    return {
      ...base,
      poiId: input.systemStay.id,
      nodeType: 'stay',
      name: input.systemStay.name,
      costAmount: money(input.systemStay.avgCost * input.rooms),
      timeConfidence: 'verified',
      reasonText: `${input.rooms} 间房 · 每晚 ¥${money(input.systemStay.avgCost)}`,
      sourceType: 'system',
      isPendingInfo: false,
    };
  }

  /**
   * 把每段交通费用写进节点（§10.1 / D15）。
   * 有坐标按直线距离折算；高德不可用或未核实锚点没有坐标时按耗时反推里程，
   * 费用不依赖实时路况，所以离线也要算出金额，否则超支会被低报。
   */
  private applyTransportCosts(
    days: PlannedDay[],
    pools: Map<string, PoiCandidate[]>,
    travelers: number,
  ): void {
    const pointOf = this.pointsOf(pools);
    let carryOver: LatLng | null = null;

    for (const day of days) {
      for (let i = 0; i < day.nodes.length; i += 1) {
        const node = day.nodes[i];
        const prev = i > 0 ? day.nodes[i - 1] : null;
        const from = prev === null ? carryOver : this.nodePoint(prev, pointOf);
        const to = this.nodePoint(node, pointOf);
        const mode = node.transportMode ?? '步行';
        const billingKm =
          from !== null && to !== null
            ? billingKmOf(mode, haversine(from, to) / 1000)
            : routeKmFromMinutes(mode, node.transportMinutes ?? 0);

        node.transportCost = money(calcTransportCost(mode, billingKm, travelers));
      }

      // 当晚住宿点位就是次日第一站的出发地
      const stay = day.nodes.find((item) => item.nodeType === 'stay');
      carryOver = stay ? this.nodePoint(stay, pointOf) ?? carryOver : carryOver;
    }
  }

  /** day_cost 与预算同口径：节点费用 + 交通费用，避免详情里「每天合计」和总花费对不上 */
  private refreshDayCosts(days: PlannedDay[]): void {
    for (const day of days) {
      day.dayCost = money(
        day.nodes.reduce((sum, node) => sum + Number(node.costAmount) + Number(node.transportCost), 0),
      );
    }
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
   * 都超就取最便宜的。超支部分不再自动降档（D11），在约束报告里如实告知。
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

  /**
   * 计算「上一个点位 → 当前点位」的交通方式与耗时。
   * 有坐标就按距离折算，没坐标退回该路段的历史固定值（fallback 由调用方给出）。
   */
  private legFrom(
    from: LatLng | null,
    to: LatLng | null,
    fallback: number,
    fallbackMode?: string,
  ): { mode: string; minutes: number } {
    const estimate = this.transport.estimateLocal(from, to);
    if (!estimate) {
      return { mode: fallbackMode ?? (fallback >= 20 ? '公交' : '步行'), minutes: fallback };
    }
    return { mode: estimate.mode, minutes: estimate.minutes };
  }

  private pointOf(poi: PoiCandidate | null): LatLng | null {
    if (!poi || poi.lat === null || poi.lng === null) return null;
    return { lat: poi.lat, lng: poi.lng };
  }

  private pointsOf(pools: Map<string, PoiCandidate[]>): Map<number, LatLng> {
    const points = new Map<number, LatLng>();
    for (const pool of pools.values()) {
      for (const poi of pool) {
        const point = this.pointOf(poi);
        if (point) points.set(poi.id, point);
      }
    }
    return points;
  }

  private nodePoint(node: PlannedNode, pointOf: Map<number, LatLng>): LatLng | null {
    if (node.poiId === null) return null;
    return pointOf.get(node.poiId) ?? null;
  }

  private dimensionsOf(condition: Condition): Dimensions {
    const travelers =
      condition.travelers.adults +
      (condition.travelers.children ?? 0) +
      (condition.travelers.elders ?? 0);
    return { travelers: Math.max(1, travelers), rooms: Math.max(1, Math.ceil(travelers / 2)) };
  }

  private buildSightNode(
    poi: PoiCandidate,
    start: string,
    travelers: number,
    rules: ReasonRule[],
    prefs: { crowd?: string[]; interest?: string[]; pace?: string[] },
    leg: { mode: string; minutes: number },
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
      costAmount: money(poi.avgCost * travelers),
      transportCost: money(0),
      transportMode: leg.mode,
      transportMinutes: leg.minutes,
      timeConfidence: this.confidence(poi.openHours, start, end),
      reasonText: `${this.reasonFor(poi, rules, prefs)} · 建议 ${minutes} 分钟`,
      sourceType: 'system',
      isPendingInfo: false,
    };
  }

  private buildFoodNode(
    poi: PoiCandidate,
    start: string,
    travelers: number,
    label: string,
    leg: { mode: string; minutes: number },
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
      costAmount: money(poi.avgCost * travelers),
      transportCost: money(0),
      transportMode: leg.mode,
      transportMinutes: leg.minutes,
      timeConfidence: this.confidence(poi.openHours, start, end),
      reasonText: `${label} · ${this.reasonFor(poi, rules, prefs)}`,
      sourceType: 'system',
      isPendingInfo: false,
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
   * 约束报告：只报告、不改节点（D11 / §9.5）。
   * 超支写 satisfied=false、gap=超出金额，并提示可在方案页调整；
   * 攻略点位排入情况单列一项，把没能排进去的点位名称如实列出（§9.6）。
   */
  private buildReport(
    days: PlannedDay[],
    budget: number,
    condition: Condition,
    anchors: AnchorOutcome,
  ): ConstraintReport {
    const total = this.totalCost(days);
    const over = Math.max(total - budget, 0);
    const nodes = days.flatMap((day) => day.nodes);
    const verifiedCount = nodes.filter((node) => node.timeConfidence === 'verified').length;

    const missed = anchors.unscheduled.map((anchor) => anchor.name);
    const anchorItem: ConstraintItem = {
      name: '攻略点位排入情况',
      satisfied: missed.length === 0,
      gap: missed.length > 0 ? `未排入 ${missed.length} 个（${missed.join('、')}）` : undefined,
      reason:
        missed.length > 0
          ? '天数不足 / 当天已排满'
          : anchors.total > 0
            ? `${anchors.scheduled} 个攻略点位已按攻略顺序排入`
            : '本次行程未包含攻略点位',
    };

    return {
      items: [
        {
          name: '预算',
          satisfied: over <= 0,
          gap: money(over),
          reason:
            over > 0
              ? `超出预算 ${money(over)} 元，可在方案页调整（删点位 / 住宿降档 / 餐标下调 / 交通降级）`
              : `已安排 ${money(total)} 元，剩余 ${money(budget - total)} 元`,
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
          reason: `${verifiedCount}/${nodes.length} 个节点时间来自官方开放信息，其余为估算`,
        },
        anchorItem,
      ],
    };
  }

  /** 总花费与预算同口径：节点费用 + 交通费用（§10.2） */
  private totalCost(days: PlannedDay[]): number {
    return (
      Math.round(
        days.reduce(
          (sum, day) =>
            sum +
            day.nodes.reduce(
              (inner, node) => inner + Number(node.costAmount) + Number(node.transportCost),
              0,
            ),
          0,
        ) * 100,
      ) / 100
    );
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

/** 同 pickCyclic，但跳过当天已被锚点占用的点位（避免同一天出现两个同样的地点） */
function pickCyclicExcluding(
  list: PoiCandidate[],
  key: string,
  cursors: Map<string, number>,
  excluded: Set<number>,
): PoiCandidate | null {
  if (list.length === 0) return null;
  const start = cursors.get(key) ?? 0;
  for (let step = 0; step < list.length; step += 1) {
    const index = (start + step) % list.length;
    const item = list[index];
    if (excluded.has(item.id)) continue;
    cursors.set(key, index + 1);
    return item;
  }
  return null;
}

function addMinutes(time: string, minutes: number): string {
  return toClock(toMinutes(time) + minutes);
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

/** 当日分钟数 → "HH:mm"，跨天按 24 小时取模 */
function toClock(minutes: number): string {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  const hour = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
