import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  ProposalAction,
  ProposalDetail,
  ProposalImpact,
  ProposalModelOutput,
  TripDetail,
} from '@zhilv/contracts';
import { proposalModelSchema } from '@zhilv/contracts';
import { ProposalRepository } from './proposal.repository';
import { DeepseekClient } from '../../../shared/llm/deepseek.client';
import { TripService } from '../trip.service';
import { TripRepository } from '../trip.repository';
import { TripEditRepository } from '../trip-edit.repository';
import { ContentService } from '../../content/content.service';

const MAX_CHANGES = 8;

/**
 * M09 AI 调整提案。
 * 分工：模型只负责「理解意图 + 选点位」，服务端负责校验与落库，
 * 因此模型永远不能直接把行程改坏。
 */
@Injectable()
export class ProposalService {
  private readonly logger = new Logger(ProposalService.name);

  constructor(
    private readonly repo: ProposalRepository,
    private readonly trips: TripService,
    private readonly tripsRepo: TripRepository,
    private readonly editRepo: TripEditRepository,
    private readonly content: ContentService,
    private readonly llm: DeepseekClient,
  ) {}

  /** 生成提案：把行程快照与候选点位交给模型，收回变更清单后校验 */
  async create(tripId: number, userId: number, instruction: string): Promise<ProposalDetail> {
    const detail = await this.trips.getDetail(tripId, userId);
    this.assertEditable(detail);

    const candidates = await this.buildCandidates(detail);
    if (candidates.length === 0) {
      throw new ConflictException({
        code: ErrorCode.ProposalInvalid,
        message: '当前行程没有可替换的候选点位',
      });
    }

    const output = await this.askModel(detail, candidates, instruction);
    const validated = this.validate(detail, candidates, output);
    if (validated.length === 0) {
      throw new ConflictException({
        code: ErrorCode.ProposalInvalid,
        message: 'AI 没有给出可执行的调整，请换个说法再试',
      });
    }

    const impact = this.computeImpact(detail, validated, candidates);
    const named = this.withDisplay(detail, validated, candidates);

    await this.repo.expirePending(tripId);
    const id = await this.repo.create({
      tripId,
      initiatorId: userId,
      instructionText: instruction,
      summary: output.summary ?? '',
      changes: named,
      impact,
    });

    const row = await this.repo.findById(id);
    this.logger.log(`提案已生成 trip=${tripId} id=${id} 变更=${validated.length}`);
    return this.toDetail(row!, detail, named);
  }

  /** 当前待处理提案：刷新页面后用来恢复卡片 */
  async pending(tripId: number, userId: number): Promise<ProposalDetail | null> {
    const trip = await this.trips.getDetail(tripId, userId);
    const rows = await this.repo.listPending(tripId);
    if (rows.length === 0) return null;
    const row = rows[0];
    return this.toDetail(row, trip, (row.changes as ProposalAction[]) ?? []);
  }

  async get(proposalId: number, userId: number): Promise<ProposalDetail> {
    const row = await this.repo.findById(proposalId);
    if (!row) throw new NotFoundException({ code: ErrorCode.ProposalInvalid, message: '提案不存在' });

    const detail = await this.trips.getDetail(Number(row.trip_id), userId);
    const changes = (row.changes as ProposalAction[]) ?? [];
    return this.toDetail(row, detail, changes);
  }

  /** 接受提案：按变更清单确定性执行，再刷新费用 */
  async apply(proposalId: number, userId: number): Promise<TripDetail> {
    const row = await this.repo.findById(proposalId);
    if (!row) throw new NotFoundException({ code: ErrorCode.ProposalInvalid, message: '提案不存在' });
    if (row.status !== 'pending') {
      throw new ConflictException({
        code: ErrorCode.ProposalInvalid,
        message: '该提案已处理或已过期',
      });
    }

    const tripId = Number(row.trip_id);
    const detail = await this.trips.getDetail(tripId, userId);
    this.assertEditable(detail);

    const changes = (row.changes as ProposalAction[]) ?? [];
    for (const change of changes) {
      await this.applyOne(tripId, detail, change);
    }
    await this.editRepo.recalcAllDayCosts(tripId);
    await this.repo.markApplied(proposalId);

    // 变更已经写进行程，日志属于辅助信息：这里失败只告警，不把成功的调整报成失败
    try {
      await this.editRepo.insertChangeLog({
        tripId,
        actorId: userId,
        actorRole: detail.myRole,
        changeType: 'ai_proposal',
        before: { proposalId, instruction: row.instruction_text },
        after: { changes },
      });
    } catch (error) {
      this.logger.warn(`变更记录写入失败 trip=${tripId} proposal=${proposalId}: ${(error as Error).message}`);
    }

    this.logger.log(`提案已应用 trip=${tripId} id=${proposalId} 变更=${changes.length}`);
    return this.trips.getDetail(tripId, userId);
  }

  async reject(proposalId: number, userId: number): Promise<void> {
    const row = await this.repo.findById(proposalId);
    if (!row) throw new NotFoundException({ code: ErrorCode.ProposalInvalid, message: '提案不存在' });
    await this.trips.getDetail(Number(row.trip_id), userId);
    await this.repo.markRejected(proposalId);
  }

  /**
   * 模型调用：只给必要上下文，并强制 JSON 输出。
   * 提示词强调「只能从候选点位里选」，减少幻觉 id。
   */
  private async askModel(
    trip: TripDetail,
    candidates: CandidatePoi[],
    instruction: string,
  ): Promise<ProposalModelOutput> {
    const snapshot = {
      budget: { amount: trip.budget.amount, spent: trip.budget.spent },
      travelers: trip.travelers,
      days: trip.days.map((day) => ({
        dayIndex: day.dayIndex,
        city: day.cityLabel,
        nodes: day.nodes.map((node) => ({
          nodeId: node.id,
          type: node.nodeType,
          name: node.name,
          start: node.startTime,
          cost: node.costAmount,
        })),
      })),
      candidates: candidates.map((item) => ({
        poiId: item.poiId,
        name: item.name,
        type: item.type,
        city: item.city,
        avgCost: item.avgCost,
      })),
    };

    const system = [
      '你是行程调整助手。根据用户的一句话诉求，输出 JSON 变更清单。',
      '只能使用给定候选点位里的 poiId，不得编造；不得修改 nodeId 之外的对象。',
      '可用动作：',
      '1) replace_poi：把某个节点换成候选点位（用于"换一个""太贵了""想去别的地方"）',
      '2) shift_time：把某节点及其后续节点整体平移 minutes 分钟（-180~180，用于"晚点出门""别太赶"）',
      '3) remove_node：删掉某个节点（用于"这个不去了"）',
      '输出格式：{"summary":"一句话概括改动","changes":[{"type":"replace_poi","nodeId":1,"poiId":2,"reason":"更便宜"}]}',
      '若无合适调整，changes 返回空数组。不要输出任何解释性文字。',
    ].join('\n');

    const user = JSON.stringify({ instruction, trip: snapshot });
    const raw = await this.llm.chatJson<unknown>(
      [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      (value) => value,
    );

    const parsed = proposalModelSchema.safeParse(raw);
    if (!parsed.success) {
      this.logger.warn(`模型输出不符合结构：${parsed.error.issues[0]?.message ?? '未知'}`);
      throw new ConflictException({
        code: ErrorCode.ProposalInvalid,
        message: 'AI 返回的调整方案无法解析，请换一种说法',
      });
    }
    return parsed.data;
  }

  /** 逐条校验：nodeId 必须属于本行程，poiId 必须在候选内 */
  private validate(
    trip: TripDetail,
    candidates: CandidatePoi[],
    output: ProposalModelOutput,
  ): ProposalAction[] {
    const nodeMap = new Map<number, { name: string; type: string; city: string }>();
    for (const day of trip.days) {
      for (const node of day.nodes) {
        nodeMap.set(node.id, { name: node.name, type: node.nodeType, city: day.cityLabel });
      }
    }
    const candidateMap = new Map(candidates.map((item) => [item.poiId, item]));

    const result: ProposalAction[] = [];
    for (const change of output.changes.slice(0, MAX_CHANGES)) {
      const node = nodeMap.get(change.nodeId);
      if (!node) continue;

      if (change.type === 'replace_poi') {
        const poi = candidateMap.get(change.poiId);
        // 住宿与景点不能互转；城市必须一致
        if (!poi || poi.city !== node.city) continue;
        if (poi.type !== node.type) continue;
        result.push(change);
        continue;
      }

      if (change.type === 'shift_time') {
        if (node.type === 'stay') continue;
        if (change.minutes === 0) continue;
        result.push(change);
        continue;
      }

      if (change.type === 'remove_node') {
        if (node.type === 'stay') continue;
        result.push(change);
      }
    }
    return result;
  }

  private computeImpact(
    trip: TripDetail,
    changes: ProposalAction[],
    candidates: CandidatePoi[],
  ): ProposalImpact {
    const nodeCost = new Map<number, number>();
    for (const day of trip.days) {
      for (const node of day.nodes) nodeCost.set(node.id, Number(node.costAmount));
    }

    const candidateCost = new Map(
      candidates.map((item) => [
        item.poiId,
        this.costOfPoi(trip, item.type, Number(item.avgCost)),
      ]),
    );

    let delta = 0;
    for (const change of changes) {
      if (change.type === 'replace_poi') {
        const before = nodeCost.get(change.nodeId) ?? 0;
        // 新点位成本 = 人均价 × 人数，与写入时的口径保持一致
        const after = candidateCost.get(change.poiId) ?? 0;
        delta += after - before;
      } else if (change.type === 'remove_node') {
        delta -= nodeCost.get(change.nodeId) ?? 0;
      }
    }

    const spent = Number(trip.budget.spent);
    const after = Math.max(0, spent + delta);
    return {
      budgetAmount: trip.budget.amount,
      costBefore: spent.toFixed(2),
      costAfter: after.toFixed(2),
      note: delta === 0 ? '金额基本不变' : delta < 0 ? `预计减少 ¥${Math.abs(delta).toFixed(0)}` : `预计增加 ¥${delta.toFixed(0)}`,
    };
  }

  private async applyOne(tripId: number, trip: TripDetail, change: ProposalAction): Promise<void> {
    const node = await this.editRepo.findNode(change.nodeId, tripId);
    if (!node) return;

    if (change.type === 'replace_poi') {
      const poi = await this.editRepo.findPoi(change.poiId);
      if (!poi) return;
      const cost = this.costOfPoi(trip, String(poi.poi_type), Number(poi.avg_cost)).toFixed(2);
      await this.editRepo.replaceNode(change.nodeId, {
        dayId: Number(node.trip_day_id),
        poiId: Number(poi.id),
        name: String(poi.name),
        nodeType: String(poi.poi_type),
        startTime: node.start_time,
        endTime: node.end_time,
        durationMinutes: Number(poi.suggested_minutes ?? node.duration_minutes ?? 90),
        costAmount: cost,
        transportMode: node.transport_mode,
        transportMinutes: node.transport_minutes,
        timeConfidence: node.time_confidence,
        reasonText: change.reason ?? 'AI 调整',
      });
      return;
    }

    if (change.type === 'shift_time') {
      await this.shiftDayNodes(trip, change.nodeId, change.minutes);
      return;
    }

    if (change.type === 'remove_node') {
      await this.editRepo.deleteNode(change.nodeId);
      await this.editRepo.recalcDayCost(Number(node.trip_day_id));
    }
  }

  /**
   * 单个节点的成本：景点/餐饮按人数，住宿按「房间 × 晚数」。
   * 与生成器保持一致，否则换酒店后预算会翻倍。
   */
  private costOfPoi(trip: TripDetail, poiType: string, avgCost: number): number {
    const travelers =
      Number(trip.travelers.adults ?? 1) +
      Number(trip.travelers.children ?? 0) +
      Number(trip.travelers.elders ?? 0);
    if (poiType === 'stay') {
      const rooms = Math.max(1, Math.ceil(travelers / 2));
      const nights = Math.max(trip.dayCount - 1, 1);
      return avgCost * rooms * nights;
    }
    return avgCost * Math.max(1, travelers);
  }

  /** 平移节点及其后续节点，避免出现时间重叠 */
  private async shiftDayNodes(trip: TripDetail, nodeId: number, minutes: number): Promise<void> {
    for (const day of trip.days) {
      const index = day.nodes.findIndex((node) => node.id === nodeId);
      if (index < 0) continue;

      for (const node of day.nodes.slice(index)) {
        if (node.nodeType === 'stay') continue;
        const start = shiftTime(node.startTime, minutes);
        const duration = Number(node.durationMinutes ?? 60);
        await this.editRepo.updateNode(node.id, { startTime: start, durationMinutes: duration });
      }
      return;
    }
  }

  /** 把「换成谁」写进展示文案，并随 proposals 一起存库，刷新后无需再查 */
  private withDisplay(
    trip: TripDetail,
    changes: ProposalAction[],
    candidates: CandidatePoi[],
  ): Array<ProposalAction & { display: string }> {
    const dayOfNode = new Map<number, number>();
    const nameOfNode = new Map<number, string>();
    for (const day of trip.days) {
      for (const node of day.nodes) {
        dayOfNode.set(node.id, day.dayIndex);
        nameOfNode.set(node.id, node.name);
      }
    }
    const poiName = new Map(candidates.map((item) => [item.poiId, item.name]));
    return changes.map((change) => ({
      ...change,
      display: this.displayOf(change, dayOfNode, nameOfNode, poiName),
    }));
  }

  private toDetail(
    row: { id: number; status: string; created_at: Date; applied_at: Date | null; instruction_text: string; impact: ProposalImpact },
    trip: TripDetail,
    changes: ProposalAction[],
  ): ProposalDetail {
    const dayOfNode = new Map<number, number>();
    const nameOfNode = new Map<number, string>();
    for (const day of trip.days) {
      for (const node of day.nodes) {
        dayOfNode.set(node.id, day.dayIndex);
        nameOfNode.set(node.id, node.name);
      }
    }

    // 新提案已带 display（含目标点位名）；历史数据回退到实时计算
    const withDisplay = changes.map((change) => {
      const stored = (change as ProposalAction & { display?: string }).display;
      return {
        ...change,
        display: stored ?? this.displayOf(change, dayOfNode, nameOfNode, new Map()),
      };
    });

    return {
      id: Number(row.id),
      tripId: Number(trip.id),
      instructionText: row.instruction_text,
      summary: (row.impact as ProposalImpact & { summary?: string }).summary ?? '',
      changes: withDisplay,
      impact: row.impact,
      status: row.status as ProposalDetail['status'],
      createdAt: row.created_at.toISOString(),
      appliedAt: row.applied_at ? row.applied_at.toISOString() : null,
    };
  }

  private displayOf(
    change: ProposalAction,
    dayOfNode: Map<number, number>,
    nameOfNode: Map<number, string>,
    poiName: Map<number, string>,
  ): string {
    const day = dayOfNode.get(change.nodeId) ?? 0;
    const name = nameOfNode.get(change.nodeId) ?? '节点';
    if (change.type === 'replace_poi') {
      const target = poiName.get(change.poiId);
      const suffix = change.reason ? `（${change.reason}）` : '';
      return target ? `D${day} ${name} → ${target}${suffix}` : `D${day} ${name} 换成新点位${suffix}`;
    }
    if (change.type === 'shift_time') {
      const dir = change.minutes > 0 ? '推迟' : '提前';
      return `D${day} 从 ${name} 开始整体${dir} ${Math.abs(change.minutes)} 分钟`;
    }
    return `D${day} 删除 ${name}${change.reason ? `（${change.reason}）` : ''}`;
  }

  private assertEditable(trip: TripDetail): void {
    if (trip.status === 'archived') {
      throw new ConflictException({ code: ErrorCode.TripNotEditable, message: '已归档的行程不能调整' });
    }
    if (!trip.canEdit) {
      throw new ConflictException({ code: ErrorCode.TripNotEditable, message: '当前没有调整权限' });
    }
  }

  /** 候选点位：同城市、同类型、未在本行程中出现过 */
  private async buildCandidates(trip: TripDetail): Promise<CandidatePoi[]> {
    const usedPoiIds = new Set<number>();
    for (const day of trip.days) {
      for (const node of day.nodes) {
        if (node.poiId) usedPoiIds.add(Number(node.poiId));
      }
    }
    const cityNames = [...new Set(trip.days.map((day) => day.cityLabel))];
    const resolved = await this.content.findDestinationNames(cityNames);

    const result: CandidatePoi[] = [];
    for (const city of resolved) {
      const pois = await this.content.listPoisByCity(city.cityCode);
      for (const poi of pois) {
        if (usedPoiIds.has(poi.id)) continue;
        result.push({
          poiId: poi.id,
          name: poi.name,
          type: poi.type,
          city: city.name,
          avgCost: poi.avgCost.toFixed(2),
        });
      }
    }
    return result.slice(0, 40);
  }
}

interface CandidatePoi {
  poiId: number;
  name: string;
  type: string;
  city: string;
  avgCost: string;
}

function shiftTime(value: string | null | undefined, minutes: number): string {
  if (!value) return '09:00';
  const [hour, minute] = value.split(':').map(Number);
  const total = Math.max(0, Math.min(23 * 60 + 59, hour * 60 + minute + minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
