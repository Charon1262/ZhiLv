import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  BudgetAdjustOption,
  BudgetAdjustResult,
  BudgetBreakdown,
  MemberRole,
  TimeConflict,
  ValidationResult,
} from '@zhilv/contracts';
import { ContentService } from '../content/content.service';
import type { PoiCandidate } from '../content/content.types';
import { DOWNGRADE_TRANSPORT_MODES, calcTransportCost, isTaxiMode, money } from './budget.config';
import {
  TripRepository,
  type DayRow,
  type NodeRow,
  type SegmentRow,
  type TripRow,
} from './trip.repository';
import { TripEditRepository } from './trip-edit.repository';

/** 每类建议最多条数、总条数上限（§10.3：避免面板刷屏） */
const MAX_OPTIONS_PER_TYPE = 5;
const MAX_OPTIONS_TOTAL = 12;
/** 默认勾选条数：省钱最多且不影响其他天 */
const MAX_RECOMMENDED = 3;
/** 住宿/餐饮降档候选：同城按人均升序取前 2 个 */
const CANDIDATES_PER_SLOT = 2;
/** 餐饮节点更新时间时的兜底午餐时刻 */
const DEFAULT_LUNCH_START = '12:00';

/** 预算与校验只需这几个字段，和仓储解耦，便于在服务层复用纯函数 */
export interface BudgetNodeView {
  id: number;
  trip_day_id: number;
  node_type: string;
  cost_amount: string;
  transport_cost: string;
  start_time: string | null;
  end_time: string | null;
}

export interface BudgetTotals {
  spent: number;
  breakdown: { sight: number; food: number; stay: number; transport: number };
}

/** 四类目汇总（§10.2）：BudgetSummary 与 BudgetValidation 共用同一口径 */
export function summarizeBudget(nodes: readonly BudgetNodeView[]): BudgetTotals {
  const breakdown = { sight: 0, food: 0, stay: 0, transport: 0 };
  for (const node of nodes) {
    const cost = Number(node.cost_amount);
    const transport = Number(node.transport_cost);
    if (node.node_type === 'sight') breakdown.sight += cost;
    else if (node.node_type === 'food') breakdown.food += cost;
    else if (node.node_type === 'stay') breakdown.stay += cost;
    breakdown.transport += transport;
  }
  breakdown.sight = round2(breakdown.sight);
  breakdown.food = round2(breakdown.food);
  breakdown.stay = round2(breakdown.stay);
  breakdown.transport = round2(breakdown.transport);
  return {
    spent: round2(
      breakdown.sight + breakdown.food + breakdown.stay + breakdown.transport,
    ),
    breakdown,
  };
}

export function breakdownToStrings(totals: BudgetTotals): BudgetBreakdown {
  return {
    sight: money(totals.breakdown.sight),
    food: money(totals.breakdown.food),
    stay: money(totals.breakdown.stay),
    transport: money(totals.breakdown.transport),
  };
}

export function travelerCount(travelers: Record<string, unknown>): number {
  const value = travelers as { adults?: number; children?: number; elders?: number };
  const total = (value.adults ?? 0) + (value.children ?? 0) + (value.elders ?? 0);
  return Math.max(1, total);
}

/** 时间冲突检测：同一天按开始时间排序，前一段结束晚于后一段开始即为冲突 */
export function detectTimeConflict(nodes: readonly BudgetNodeView[]): TimeConflict {
  const byDay = new Map<number, BudgetNodeView[]>();
  for (const node of nodes) {
    if (!node.start_time || !node.end_time) continue;
    const key = Number(node.trip_day_id);
    const list = byDay.get(key) ?? [];
    list.push(node);
    byDay.set(key, list);
  }

  let minutes = 0;
  const nodeIds: number[] = [];
  for (const list of byDay.values()) {
    const timed = [...list].sort((a, b) =>
      String(a.start_time).localeCompare(String(b.start_time)),
    );
    for (let i = 1; i < timed.length; i += 1) {
      const prevEnd = toMinutes(String(timed[i - 1].end_time));
      const currentStart = toMinutes(String(timed[i].start_time));
      if (prevEnd > currentStart) {
        minutes += prevEnd - currentStart;
        nodeIds.push(Number(timed[i - 1].id), Number(timed[i].id));
      }
    }
  }

  return { detected: minutes > 0, nodeIds: [...new Set(nodeIds)], minutes };
}

type DecodedAction =
  | { type: 'remove_node'; nodeId: number }
  | { type: 'downgrade_stay'; fromPoiId: number; toPoiId: number }
  | { type: 'downgrade_food'; dayId: number; fromPoiId: number; toPoiId: number }
  | { type: 'change_transport'; nodeId: number; mode: string };

interface AdvisorContext {
  trip: TripRow;
  budget: number;
  travelers: number;
  rooms: number;
  days: DayRow[];
  nodes: NodeRow[];
  /** dayId → 所属城市，用于找同城候选池 */
  cityOfDay: Map<number, { cityCode: string; cityName: string }>;
  dayIndexById: Map<number, number>;
  pools: Map<string, PoiCandidate[]>;
}

interface ActionOutcome {
  saving: number;
  nodeId: number | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** 复核不通过的动作只跳过，不中断其他动作（§10.4） */
class SkippableActionError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'SkippableActionError';
  }
}

/**
 * 超预算调整建议（M08 / §10.3–10.4）。
 *
 * 生成阶段不再自动降档（D11），改成「服务端给可勾选的动作 + 用户勾选后应用」：
 * 建议是纯规则计算且不落库，actionId 用确定性编码，应用时按编码重新解析并复核，
 * 天然幂等——节点被删了、候选变贵了都会进 skipped，而不是把整个请求打回。
 */
@Injectable()
export class BudgetAdvisorService {
  private readonly logger = new Logger(BudgetAdvisorService.name);

  constructor(
    private readonly repo: TripRepository,
    private readonly editRepo: TripEditRepository,
    private readonly content: ContentService,
  ) {}

  /** 建议清单（供校验接口与方案页实时刷新） */
  async list(tripId: number): Promise<BudgetAdjustOption[]> {
    const context = await this.loadContext(tripId);
    return this.buildOptions(context);
  }

  /** 校验结果：超支时附建议与默认勾选项，未超支不返回这两个字段（§13.3） */
  async validate(tripId: number): Promise<ValidationResult> {
    const context = await this.loadContext(tripId);
    const totals = summarizeBudget(context.nodes);
    const overAmount = round2(Math.max(totals.spent - context.budget, 0));

    const result: ValidationResult = {
      budget: {
        over: overAmount > 0,
        overAmount: money(overAmount),
        requiresConcession: overAmount > 0,
        spent: money(totals.spent),
        budget: money(context.budget),
        breakdown: breakdownToStrings(totals),
      },
      timeConflict: detectTimeConflict(context.nodes),
    };

    if (overAmount > 0) {
      const options = this.buildOptions(context);
      result.budgetOptions = options;
      result.recommendedOptionIds = this.pickRecommended(options);
    }

    return result;
  }

  /**
   * 应用调整（§10.4）：逐个解码复核 → 执行 → 重算 → 写变更记录 → 返回最新校验结果。
   * 住宿降档会改动多天花费，仅创建者可做（复用 12005）。
   */
  async apply(
    tripId: number,
    actionIds: string[],
    actor: { userId: number; role: MemberRole },
  ): Promise<BudgetAdjustResult> {
    if (actionIds.some((id) => id.startsWith('stay:')) && actor.role !== 'owner') {
      throw new ForbiddenException({
        code: ErrorCode.MemberCannotEditBudget,
        message: '住宿降档会改动多天的花费，仅创建者可以调整',
      });
    }

    const context = await this.loadContext(tripId);
    const applied: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    let saving = 0;

    for (const raw of actionIds) {
      const action = decodeActionId(raw);
      if (action === null) {
        skipped.push({ id: raw, reason: '无法识别的调整动作' });
        continue;
      }

      try {
        const outcome = await this.execute(context, action);
        applied.push(raw);
        saving += outcome.saving;
        await this.editRepo.insertChangeLog({
          tripId,
          actorId: actor.userId,
          actorRole: actor.role,
          changeType: 'budget_adjust',
          targetNodeId: outcome.nodeId,
          before: { actionId: raw, ...outcome.before },
          after: { actionId: raw, ...outcome.after },
        });
      } catch (error) {
        if (error instanceof SkippableActionError) {
          skipped.push({ id: raw, reason: error.message });
          continue;
        }
        throw error;
      }
    }

    if (applied.length > 0) {
      await this.editRepo.recalcAllDayCosts(tripId);
      this.logger.log(
        `预算调整 tripId=${tripId} 应用=${applied.length} 跳过=${skipped.length} 节省=${money(saving)}`,
      );
    }

    return {
      applied,
      skipped,
      saving: money(round2(saving)),
      validation: await this.validate(tripId),
    };
  }

  private async loadContext(tripId: number): Promise<AdvisorContext> {
    const trip = await this.repo.findTrip(tripId);
    if (!trip) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }

    const [segments, days, nodes] = await Promise.all([
      this.repo.listSegments(tripId),
      this.repo.listDays(tripId),
      this.repo.listNodes(tripId),
    ]);

    const segmentById = new Map<number, SegmentRow>(
      segments.map((segment) => [Number(segment.id), segment]),
    );
    const cityOfDay = new Map<number, { cityCode: string; cityName: string }>();
    const dayIndexById = new Map<number, number>();
    for (const day of days) {
      const segment = segmentById.get(Number(day.city_segment_id));
      cityOfDay.set(Number(day.id), {
        cityCode: segment?.city_code ?? '',
        cityName: segment?.city_name ?? day.city_label,
      });
      dayIndexById.set(Number(day.id), Number(day.day_index));
    }

    const cityCodes = [
      ...new Set(
        [...cityOfDay.values()].map((city) => city.cityCode).filter((code) => code.length > 0),
      ),
    ];
    const lists = await Promise.all(cityCodes.map((code) => this.content.listPoisByCity(code)));
    const pools = new Map<string, PoiCandidate[]>();
    cityCodes.forEach((code, index) => pools.set(code, lists[index]));

    const travelers = travelerCount(trip.travelers);
    return {
      trip,
      budget: Number(trip.budget_amount),
      travelers,
      rooms: Math.max(1, Math.ceil(travelers / 2)),
      days,
      nodes,
      cityOfDay,
      dayIndexById,
      pools,
    };
  }

  private buildOptions(context: AdvisorContext): BudgetAdjustOption[] {
    return this.limitTotal([
      this.removeOptions(context),
      this.stayOptions(context),
      this.foodOptions(context),
      this.transportOptions(context),
    ]);
  }

  /**
   * 删节点：所有节点（含攻略锚点）都能删，但排序上系统补位节点在前、锚点在后，
   * 同组内「省得多 + 影响小」优先（§9.5）。
   */
  private removeOptions(context: AdvisorContext): BudgetAdjustOption[] {
    return context.nodes
      .map((node) => ({
        node,
        saving: round2(Number(node.cost_amount) + Number(node.transport_cost)),
      }))
      .filter((item) => item.saving > 0)
      .sort(
        (a, b) =>
          anchorWeight(a.node) - anchorWeight(b.node) ||
          b.saving - a.saving ||
          Number(a.node.id) - Number(b.node.id),
      )
      .slice(0, MAX_OPTIONS_PER_TYPE)
      .map(({ node, saving }) => {
        const dayIndex = context.dayIndexById.get(Number(node.trip_day_id)) ?? 0;
        const clock = node.start_time === null ? '' : ` ${String(node.start_time).slice(0, 5)}`;
        return {
          id: `remove:node:${Number(node.id)}`,
          type: 'remove_node',
          title: `删去 ${node.name}`,
          detail: `位于第 ${dayIndex} 天${clock}，可省 ¥${money(saving)}`,
          savingAmount: money(saving),
          affectedNodeIds: [Number(node.id)],
          affectsOtherDays: false,
          isAnchor: node.source_type === 'guide',
        };
      });
  }

  /** 住宿降档：同城住宿池按人均升序取前 2，作用于该城市全部住宿节点 */
  private stayOptions(context: AdvisorContext): BudgetAdjustOption[] {
    const options: BudgetAdjustOption[] = [];
    const stayNodes = context.nodes.filter(
      (node) => node.node_type === 'stay' && node.poi_id !== null,
    );
    if (stayNodes.length === 0) return options;

    const byCity = new Map<string, NodeRow[]>();
    for (const node of stayNodes) {
      const city = context.cityOfDay.get(Number(node.trip_day_id));
      if (!city || city.cityCode.length === 0) continue;
      const list = byCity.get(city.cityCode) ?? [];
      list.push(node);
      byCity.set(city.cityCode, list);
    }

    for (const [cityCode, nodes] of byCity) {
      const fromPoiId = Number(nodes[0].poi_id);
      const currentPerRoom = round2(Number(nodes[0].cost_amount) / context.rooms);
      if (currentPerRoom <= 0) continue;

      const candidates = (context.pools.get(cityCode) ?? [])
        .filter((poi) => poi.type === 'stay' && poi.id !== fromPoiId && poi.avgCost < currentPerRoom)
        .sort((a, b) => a.avgCost - b.avgCost || a.id - b.id)
        .slice(0, CANDIDATES_PER_SLOT);

      for (const candidate of candidates) {
        const saving = round2((currentPerRoom - candidate.avgCost) * context.rooms * nodes.length);
        if (saving <= 0) continue;
        options.push({
          id: `stay:${fromPoiId}-${candidate.id}`,
          type: 'downgrade_stay',
          title: `住宿降到 ¥${money(candidate.avgCost)}/晚`,
          detail: `${nodes[0].name} → ${candidate.name}，${nodes.length} 晚可省 ¥${money(saving)}`,
          savingAmount: money(saving),
          affectedNodeIds: nodes.map((node) => Number(node.id)),
          // 住宿降档会改动多天，必须在建议上标注影响面（BR-13）
          affectsOtherDays: true,
          isAnchor: nodes.some((node) => node.source_type === 'guide'),
        });
      }
    }

    return options
      .sort((a, b) => Number(b.savingAmount) - Number(a.savingAmount))
      .slice(0, MAX_OPTIONS_PER_TYPE);
  }

  /** 餐标下调：每顿正餐换同城更便宜的候选（前 2 个），省人均差价 × 人数 */
  private foodOptions(context: AdvisorContext): BudgetAdjustOption[] {
    const options: BudgetAdjustOption[] = [];

    for (const node of context.nodes) {
      if (node.node_type !== 'food' || node.poi_id === null) continue;
      const city = context.cityOfDay.get(Number(node.trip_day_id));
      if (!city || city.cityCode.length === 0) continue;

      const fromPoiId = Number(node.poi_id);
      const currentPerPerson = round2(Number(node.cost_amount) / context.travelers);
      if (currentPerPerson <= 0) continue;

      // 只排除「同一天已排」的点位：换同城更便宜的家店是降档建议，
      // 若把整趟行程用过的点位都排除，小城市餐池会被一次用尽，建议永远为空。
      const usedToday = new Set(
        context.nodes
          .filter((item) => Number(item.trip_day_id) === Number(node.trip_day_id))
          .map((item) => (item.poi_id === null ? null : Number(item.poi_id)))
          .filter((id): id is number => id !== null),
      );

      const candidates = (context.pools.get(city.cityCode) ?? [])
        .filter(
          (poi) =>
            poi.type === 'food' &&
            poi.id !== fromPoiId &&
            !usedToday.has(poi.id) &&
            poi.avgCost < currentPerPerson,
        )
        .sort((a, b) => a.avgCost - b.avgCost || a.id - b.id)
        .slice(0, CANDIDATES_PER_SLOT);

      for (const candidate of candidates) {
        const saving = round2((currentPerPerson - candidate.avgCost) * context.travelers);
        if (saving <= 0) continue;
        options.push({
          id: `food:${Number(node.trip_day_id)}:${fromPoiId}-${candidate.id}`,
          type: 'downgrade_food',
          title: `餐标下调至 ¥${money(candidate.avgCost)}/人`,
          detail: `${node.name} → ${candidate.name}，可省 ¥${money(saving)}`,
          savingAmount: money(saving),
          affectedNodeIds: [Number(node.id)],
          affectsOtherDays: false,
          isAnchor: node.source_type === 'guide',
        });
      }
    }

    return options
      .sort((a, b) => Number(b.savingAmount) - Number(a.savingAmount))
      .slice(0, MAX_OPTIONS_PER_TYPE);
  }

  /** 交通降级：打车段改地铁/公交，按费率表重算，省不出钱就不给建议 */
  private transportOptions(context: AdvisorContext): BudgetAdjustOption[] {
    const options: BudgetAdjustOption[] = [];

    for (const node of context.nodes) {
      if (!isTaxiMode(node.transport_mode)) continue;
      const current = round2(Number(node.transport_cost));
      if (current <= 0) continue;

      const dayIndex = context.dayIndexById.get(Number(node.trip_day_id)) ?? 0;
      for (const mode of DOWNGRADE_TRANSPORT_MODES) {
        // 地铁/公交是人次固定价，与里程无关
        const cost = round2(calcTransportCost(mode, 0, context.travelers));
        const saving = round2(current - cost);
        if (saving <= 0) continue;
        options.push({
          id: `transport:${Number(node.id)}:${mode}`,
          type: 'change_transport',
          title: `到${node.name}的这段改${mode}`,
          detail: `第 ${dayIndex} 天，${node.transport_mode} → ${mode}，可省 ¥${money(saving)}`,
          savingAmount: money(saving),
          affectedNodeIds: [Number(node.id)],
          affectsOtherDays: false,
          isAnchor: node.source_type === 'guide',
        });
      }
    }

    return options
      .sort((a, b) => Number(b.savingAmount) - Number(a.savingAmount))
      .slice(0, MAX_OPTIONS_PER_TYPE);
  }

  /** 默认勾选：省钱最多且不影响其他天（BR-13 影响面最小优先） */
  private pickRecommended(options: BudgetAdjustOption[]): string[] {
    return [...options]
      .filter((option) => !option.affectsOtherDays)
      .sort((a, b) => Number(b.savingAmount) - Number(a.savingAmount))
      .slice(0, MAX_RECOMMENDED)
      .map((option) => option.id);
  }

  /**
   * 总数封顶：每类已各自截断到 5 条，再按「砍最长的一类」逐步收敛到 12 条，
   * 保证四类建议都还有机会出现在面板里，而不是被省钱多的一类挤光。
   */
  private limitTotal(groups: BudgetAdjustOption[][]): BudgetAdjustOption[] {
    const queues = groups.map((group) => [...group]);
    let total = queues.reduce((sum, group) => sum + group.length, 0);

    while (total > MAX_OPTIONS_TOTAL) {
      let longest = 0;
      for (let i = 1; i < queues.length; i += 1) {
        if (queues[i].length > queues[longest].length) longest = i;
      }
      if (queues[longest].length === 0) break;
      queues[longest].pop();
      total -= 1;
    }

    return queues.flat();
  }

  private async execute(
    context: AdvisorContext,
    action: DecodedAction,
  ): Promise<ActionOutcome> {
    switch (action.type) {
      case 'remove_node':
        return this.executeRemove(context, action.nodeId);
      case 'downgrade_stay':
        return this.executeStay(context, action.fromPoiId, action.toPoiId);
      case 'downgrade_food':
        return this.executeFood(context, action.dayId, action.fromPoiId, action.toPoiId);
      case 'change_transport':
        return this.executeTransport(context, action.nodeId, action.mode);
    }
  }

  private async executeRemove(context: AdvisorContext, nodeId: number): Promise<ActionOutcome> {
    const node = context.nodes.find((item) => Number(item.id) === nodeId);
    if (!node) throw new SkippableActionError('节点已被删除');

    const saving = round2(Number(node.cost_amount) + Number(node.transport_cost));
    if (saving <= 0) throw new SkippableActionError('该节点已无费用可省');

    await this.editRepo.deleteNode(nodeId);
    await this.editRepo.recalcDayCost(Number(node.trip_day_id));
    context.nodes = context.nodes.filter((item) => Number(item.id) !== nodeId);

    return {
      saving,
      nodeId,
      before: { name: node.name, costAmount: node.cost_amount, transportCost: node.transport_cost },
      after: { name: node.name, removed: true },
    };
  }

  /** 住宿降档：该城市全部住宿节点一起换，避免出现「同一家酒店两种价格」 */
  private async executeStay(
    context: AdvisorContext,
    fromPoiId: number,
    toPoiId: number,
  ): Promise<ActionOutcome> {
    const stays = context.nodes.filter(
      (node) => node.node_type === 'stay' && node.poi_id !== null && Number(node.poi_id) === fromPoiId,
    );
    if (stays.length === 0) throw new SkippableActionError('住宿节点已变更');

    const target = await this.editRepo.findPoi(toPoiId);
    if (!target || target.poi_type !== 'stay') {
      throw new SkippableActionError('住宿候选已失效');
    }

    const newCost = round2(Number(target.avg_cost ?? 0) * context.rooms);
    const oldCost = Number(stays[0].cost_amount);
    if (newCost >= oldCost) throw new SkippableActionError('该住宿已不再更便宜');

    let saving = 0;
    for (const stay of stays) {
      await this.editRepo.replaceNode(Number(stay.id), {
        dayId: Number(stay.trip_day_id),
        poiId: Number(target.id),
        name: target.name,
        nodeType: 'stay',
        startTime: stay.start_time,
        endTime: stay.end_time,
        durationMinutes: stay.duration_minutes ?? 0,
        costAmount: money(newCost),
        transportMode: stay.transport_mode,
        transportMinutes: stay.transport_minutes,
        timeConfidence: stay.time_confidence,
        reasonText: `住宿降档为 ${target.name}`,
      });
      saving += Number(stay.cost_amount) - newCost;
      // 同步内存快照：同一批里后续动作要按最新金额复核
      stay.poi_id = Number(target.id);
      stay.name = target.name;
      stay.cost_amount = money(newCost);
      stay.reason_text = `住宿降档为 ${target.name}`;
    }

    return {
      saving: round2(saving),
      nodeId: Number(stays[0].id),
      before: { poiId: fromPoiId, costAmount: money(oldCost) },
      after: { poiId: Number(target.id), costAmount: money(newCost) },
    };
  }

  private async executeFood(
    context: AdvisorContext,
    dayId: number,
    fromPoiId: number,
    toPoiId: number,
  ): Promise<ActionOutcome> {
    const node = context.nodes.find(
      (item) =>
        Number(item.trip_day_id) === dayId &&
        item.node_type === 'food' &&
        item.poi_id !== null &&
        Number(item.poi_id) === fromPoiId,
    );
    if (!node) throw new SkippableActionError('餐标候选已失效');

    const target = await this.editRepo.findPoi(toPoiId);
    if (!target || target.poi_type !== 'food') {
      throw new SkippableActionError('餐标候选已失效');
    }

    const newCost = round2(Number(target.avg_cost ?? 0) * context.travelers);
    const oldCost = Number(node.cost_amount);
    if (newCost >= oldCost) throw new SkippableActionError('该餐标已不再更便宜');

    const start = node.start_time === null ? DEFAULT_LUNCH_START : String(node.start_time).slice(0, 5);
    const duration = Number(target.suggested_minutes ?? node.duration_minutes ?? 60);

    await this.editRepo.replaceNode(Number(node.id), {
      dayId,
      poiId: Number(target.id),
      name: target.name,
      nodeType: 'food',
      startTime: start,
      endTime: addMinutes(start, duration),
      durationMinutes: duration,
      costAmount: money(newCost),
      transportMode: node.transport_mode,
      transportMinutes: node.transport_minutes,
      timeConfidence: node.time_confidence,
      reasonText: `餐标下调为 ${target.name}`,
    });

    node.poi_id = Number(target.id);
    node.name = target.name;
    node.cost_amount = money(newCost);
    node.duration_minutes = duration;
    node.reason_text = `餐标下调为 ${target.name}`;

    return {
      saving: round2(oldCost - newCost),
      nodeId: Number(node.id),
      before: { name: fromPoiId, costAmount: money(oldCost) },
      after: { name: target.name, costAmount: money(newCost) },
    };
  }

  private async executeTransport(
    context: AdvisorContext,
    nodeId: number,
    mode: string,
  ): Promise<ActionOutcome> {
    const node = context.nodes.find((item) => Number(item.id) === nodeId);
    if (!node) throw new SkippableActionError('节点已被删除');
    if (!isTaxiMode(node.transport_mode)) throw new SkippableActionError('该路段已不是打车');
    if (!DOWNGRADE_TRANSPORT_MODES.includes(mode)) {
      throw new SkippableActionError('不支持的交通方式');
    }

    const current = round2(Number(node.transport_cost));
    const cost = round2(calcTransportCost(mode, 0, context.travelers));
    const saving = round2(current - cost);
    if (saving <= 0) throw new SkippableActionError('已无节省空间');

    const beforeMode = node.transport_mode;
    await this.editRepo.updateNodeTransport(nodeId, { mode, transportCost: money(cost) });
    node.transport_mode = mode;
    node.transport_cost = money(cost);

    return {
      saving,
      nodeId,
      before: { name: node.name, mode: beforeMode, transportCost: money(current) },
      after: { name: node.name, mode, transportCost: money(cost) },
    };
  }
}

/** actionId 解码（§8.3 确定性编码）；解码失败只跳过该动作 */
function decodeActionId(id: string): DecodedAction | null {
  const parts = id.split(':');

  if (parts.length === 3 && parts[0] === 'remove' && parts[1] === 'node') {
    const nodeId = toPositiveInt(parts[2]);
    return nodeId === null ? null : { type: 'remove_node', nodeId };
  }

  if (parts.length === 2 && parts[0] === 'stay') {
    const pair = decodePoiPair(parts[1]);
    return pair === null ? null : { type: 'downgrade_stay', fromPoiId: pair[0], toPoiId: pair[1] };
  }

  if (parts.length === 3 && parts[0] === 'food') {
    const dayId = toPositiveInt(parts[1]);
    const pair = decodePoiPair(parts[2]);
    if (dayId === null || pair === null) return null;
    return { type: 'downgrade_food', dayId, fromPoiId: pair[0], toPoiId: pair[1] };
  }

  if (parts.length === 3 && parts[0] === 'transport') {
    const nodeId = toPositiveInt(parts[1]);
    const mode = parts[2];
    if (nodeId === null || !DOWNGRADE_TRANSPORT_MODES.includes(mode)) return null;
    return { type: 'change_transport', nodeId, mode };
  }

  return null;
}

function decodePoiPair(raw: string): [number, number] | null {
  const [from, to] = raw.split('-');
  const fromId = toPositiveInt(from);
  const toId = toPositiveInt(to);
  return fromId === null || toId === null ? null : [fromId, toId];
}

function toPositiveInt(raw: string | undefined): number | null {
  if (raw === undefined || raw.length === 0) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 攻略点位权重：系统节点排前面，优先建议删系统补位点（§9.5） */
function anchorWeight(node: NodeRow): number {
  return node.source_type === 'guide' ? 1 : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function addMinutes(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = hour * 60 + minute + minutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

function toMinutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}
