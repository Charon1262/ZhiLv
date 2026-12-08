import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import { AnalyticsService } from '../../shared/analytics/analytics.module';
import type {
  BudgetAdjustResult,
  Condition,
  ConstraintReport,
  Coordinate,
  HomeTrip,
  MemberRole,
  NodeCandidate,
  NodeSource,
  NodeType,
  ReplaceNodeInput,
  TimeConfidence,
  TripChangeEntry,
  TripCoverItem,
  TripDetail,
  TripDay,
  TripNode,
  UpdateNodeInput,
  ValidationResult,
} from '@zhilv/contracts';
import type { GenerateAccepted, GenerateTripInput, TripListEntry } from '@zhilv/contracts';
import { BudgetAdvisorService, breakdownToStrings, summarizeBudget } from './budget-advisor.service';
import { money } from './budget.config';
import { TripRepository } from './trip.repository';
import { TripEditRepository, type NodeSnapshot } from './trip-edit.repository';
import { TripGeneratorService } from './trip-generator.service';
import { QueueService, TaskService, TRIP_GENERATE_JOB } from '../../shared/queue/queue.module';
import { AmapPhotoService } from '../../shared/map/amap-photo.service';

/** 单次取封面的点位数上限：接口耗时 ≈ N × 高德限速间隔，6 个约 2 秒 */
const COVER_LIMIT = 6;

/** D2 规划域：行程生成与读取（M07 / M08） */
@Injectable()
export class TripService {
  private readonly logger = new Logger(TripService.name);

  constructor(
    private readonly repo: TripRepository,
    private readonly editRepo: TripEditRepository,
    private readonly analytics: AnalyticsService,
    private readonly generator: TripGeneratorService,
    private readonly tasks: TaskService,
    private readonly queue: QueueService,
    private readonly budgetAdvisor: BudgetAdvisorService,
    private readonly photos: AmapPhotoService,
  ) {}

  /**
   * 时间轴封面：按天补齐「没有自有封面」的节点，实时取一张高德图。
   *
   * 合规边界（设计 08）：只展示，不落库、不缓存、不转存；每次调用都真实请求。
   * 因此这里刻意用「按天」而不是「整份行程」：一次最多 6 个点位，切天才会再取。
   * 任何一个点位取不到就跳过，客户端保留占位，不回退成报错。
   */
  async listDayCovers(tripId: number, dayId: number, userId: number): Promise<TripCoverItem[]> {
    await this.requireTrip(tripId, userId);
    if (!this.photos.listEnabled) return [];

    const candidates = await this.repo.listCoverCandidates(tripId, dayId, COVER_LIMIT);
    const items: TripCoverItem[] = [];
    for (const candidate of candidates) {
      const [photo] = await this.photos.fetchPhotos(
        {
          poiId: Number(candidate.poi_id),
          name: candidate.name,
          cityName: candidate.city_name,
          vendorRef: candidate.vendor_ref,
        },
        1,
        // 批量场景排队等限速：详情页可以少图，时间轴不能"只出一两张"
        { wait: true },
      );
      if (photo) items.push({ poiId: Number(candidate.poi_id), url: photo.url });
    }
    return items;
  }

  /** 提交生成：立即返回 taskId，由 worker 异步执行（04 §3.3） */
  async requestGenerate(userId: number, input: GenerateTripInput): Promise<GenerateAccepted> {
    const taskId = await this.tasks.create('queued');
    await this.queue.add(TRIP_GENERATE_JOB, {
      taskId,
      ownerId: userId,
      condition: input.condition,
      source: input.source,
    });
    this.logger.log(`生成任务已入队 taskId=${taskId} owner=${userId}`);
    return { taskId, status: 'running', estimatedSeconds: 3 };
  }

  /** 由 worker 调用 */
  async runGeneration(
    taskId: number,
    ownerId: number,
    condition: Condition,
    source: 'form' | 'chat' | 'import' = 'form',
  ): Promise<void> {
    try {
      await this.tasks.progress(taskId, 30, 'planning');
      const tripId = await this.generator.generate(condition, ownerId, source);
      await this.tasks.succeed(taskId, { tripId });
      await this.analytics.record({
        eventName: 'trip_generated',
        userId: ownerId,
        tripId,
      });
    } catch (error) {
      const message = (error as Error).message ?? '生成失败';
      this.logger.error(`生成任务失败 taskId=${taskId}: ${message}`);
      await this.tasks.fail(taskId, ErrorCode.InvalidCondition, message);
      throw error;
    }
  }

  async getDetail(tripId: number, userId: number): Promise<TripDetail> {
    const trip = await this.repo.findTrip(tripId);
    // 草稿仅创建者可见（BR-18）；不存在与无权访问一律 404，不暴露存在性
    if (!trip || (trip.status === 'draft' && Number(trip.owner_id) !== userId)) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }

    const visible = await this.repo.isVisibleTo(tripId, userId);
    if (!visible) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }

    const [segments, days, nodes, members] = await Promise.all([
      this.repo.listSegments(tripId),
      this.repo.listDays(tripId),
      this.repo.listNodes(tripId),
      this.repo.listMembers(tripId),
    ]);

    const nodesByDay = new Map<number, TripNode[]>();
    for (const node of nodes) {
      const mapped: TripNode = {
        id: Number(node.id),
        seq: Number(node.seq),
        nodeType: node.node_type as NodeType,
        poiId: node.poi_id === null ? null : Number(node.poi_id),
        name: node.name,
        startTime: trimTime(node.start_time),
        endTime: trimTime(node.end_time),
        durationMinutes: node.duration_minutes === null ? null : Number(node.duration_minutes),
        costAmount: money(Number(node.cost_amount)),
        transportCost: money(Number(node.transport_cost)),
        transport:
          node.transport_mode === null
            ? null
            : { mode: node.transport_mode, minutes: Number(node.transport_minutes ?? 0) },
        timeConfidence: node.time_confidence as TimeConfidence,
        reasonText: node.reason_text,
        coverUrl: node.cover_url,
        openHours: node.open_hours,
        address: node.address,
        avgCost: node.avg_cost,
        coordinate: toCoordinate(node.lat, node.lng),
        tags: node.tags ?? [],
        sourceType: node.source_type as NodeSource,
        isPendingInfo: node.is_pending_info,
      };
      const list = nodesByDay.get(Number(node.trip_day_id)) ?? [];
      list.push(mapped);
      nodesByDay.set(Number(node.trip_day_id), list);
    }

    const mappedDays: TripDay[] = days.map((day) => ({
      id: Number(day.id),
      dayIndex: Number(day.day_index),
      date: toDateString(day.trip_date),
      cityLabel: day.city_label,
      citySegmentId: Number(day.city_segment_id),
      dayCost: money(Number(day.day_cost)),
      nodes: nodesByDay.get(Number(day.id)) ?? [],
    }));

    // 预算四类目（§10.2）：spent = 门票 + 餐饮 + 住宿 + 交通
    const totals = summarizeBudget(nodes);
    const budgetAmount = Number(trip.budget_amount);
    const myRole: MemberRole = Number(trip.owner_id) === userId ? 'owner' : 'member';

    return {
      id: Number(trip.id),
      title: trip.title,
      status: trip.status,
      startDate: toDateString(trip.start_date),
      endDate: toDateString(trip.end_date),
      dayCount: Number(trip.day_count),
      cities: segments.map((segment) => segment.city_name).join(' · '),
      inputSource: trip.input_source as TripDetail['inputSource'],
      condition: trip.condition_snapshot,
      travelers: trip.travelers as unknown as TripDetail['travelers'],
      budgetAmount: money(budgetAmount),
      spentAmount: money(totals.spent),
      budget: {
        amount: money(budgetAmount),
        spent: money(totals.spent),
        remaining: money(budgetAmount - totals.spent),
        isEstimated: trip.budget_is_estimated,
        breakdown: breakdownToStrings(totals),
      },
      constraintReport: trip.constraint_report as ConstraintReport,
      days: mappedDays,
      members,
      myRole,
      canEdit: myRole === 'owner' && trip.status !== 'archived',
    };
  }

  async listTrips(userId: number): Promise<TripListEntry[]> {
    const rows = await this.repo.listTripsOfUser(userId, 50);
    return (rows as Array<{
      id: number;
      title: string;
      status: string;
      start_date: Date;
      end_date: Date;
      day_count: number;
      budget_amount: string;
      spent: string;
      cities: string | null;
    }>).map((row) => ({
      id: Number(row.id),
      title: row.title,
      status: row.status,
      startDate: toDateString(row.start_date),
      endDate: toDateString(row.end_date),
      dayCount: Number(row.day_count),
      cities: row.cities,
      spentAmount: Number(row.spent).toFixed(2),
      budgetAmount: Number(row.budget_amount).toFixed(2),
    }));
  }

  async listRecentTrips(userId: number, limit = 3): Promise<HomeTrip[]> {
    return this.repo.listRecentTrips(userId, limit);
  }

  async getLastCondition(userId: number): Promise<Condition | null> {
    return this.repo.findLastCondition(userId);
  }

  /* ------------------------------ M08 编辑 ------------------------------ */

  /** 草稿转正式：仅创建者，且状态必须是 draft */
  async confirm(tripId: number, userId: number): Promise<TripDetail> {
    const { trip, role } = await this.requireTrip(tripId, userId);
    if (role !== 'owner') {
      throw new ConflictException({ code: ErrorCode.Forbidden, message: '仅创建者可以保存行程' });
    }
    if (trip.status !== 'draft') {
      throw new ConflictException({
        code: ErrorCode.TripNotEditable,
        message: '只有草稿可以保存为正式行程',
      });
    }
    const ok = await this.editRepo.confirmTrip(tripId);
    if (!ok) {
      throw new ConflictException({ code: ErrorCode.Conflict, message: '行程状态已变化，请刷新' });
    }
    return this.getDetail(tripId, userId);
  }

  async updateTitle(tripId: number, userId: number, title: string): Promise<TripDetail> {
    const { trip, role } = await this.requireEditable(tripId, userId);
    await this.editRepo.updateTitle(tripId, title);
    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: role,
      changeType: 'condition_change',
      before: { title: trip.title },
      after: { title },
    });
    return this.getDetail(tripId, userId);
  }

  /** 最近删除：只列创建者自己的、还在可恢复期内的 */
  async listDeleted(userId: number): Promise<
    Array<{
      id: number;
      title: string;
      startDate: string;
      dayCount: number;
      deletedAt: string;
      daysLeft: number;
    }>
  > {
    const rows = await this.repo.listDeletedTrips(userId, 20);
    return (
      rows as Array<{
        id: number;
        title: string;
        start_date: string;
        day_count: number;
        deleted_at: Date;
        days_left: number;
      }>
    ).map((row) => ({
      id: Number(row.id),
      title: row.title,
      startDate: typeof row.start_date === 'string' ? row.start_date : String(row.start_date).slice(0, 10),
      dayCount: Number(row.day_count),
      deletedAt: row.deleted_at.toISOString(),
      daysLeft: Math.max(0, Number(row.days_left)),
    }));
  }

  async restore(tripId: number, userId: number): Promise<void> {
    const rows = await this.repo.listDeletedTrips(userId, 50);
    const hit = (rows as Array<{ id: number }>).find((row) => Number(row.id) === tripId);
    if (!hit) {
      throw new NotFoundException({
        code: ErrorCode.NotFound,
        message: '行程不存在或已超过可恢复期',
      });
    }
    await this.editRepo.restore(tripId);
    this.logger.log(`行程已恢复 tripId=${tripId}`);
  }

  async remove(tripId: number, userId: number): Promise<void> {
    const { role } = await this.requireTrip(tripId, userId);
    if (role !== 'owner') {
      throw new ConflictException({ code: ErrorCode.Forbidden, message: '仅创建者可以删除行程' });
    }
    await this.editRepo.softDelete(tripId);
    this.logger.warn(`行程已软删除 tripId=${tripId}（30 天后清理）`);
  }

  async copy(tripId: number, userId: number, title?: string): Promise<number> {
    const { trip } = await this.requireTrip(tripId, userId);
    const newTitle = title?.trim() || `${trip.title}（副本）`;
    const newTripId = await this.editRepo.copyTrip(tripId, userId, newTitle);

    // 复制的行程需要重算每天费用（节点是原样复制的，费用已带上）
    await this.editRepo.recalcAllDayCosts(newTripId);
    return newTripId;
  }

  async listChanges(tripId: number, userId: number): Promise<TripChangeEntry[]> {
    await this.requireTrip(tripId, userId);
    return this.editRepo.listChangeLogs(tripId, 50);
  }

  /** 修改节点：时间、时长、金额、名称；超预算默认拒绝（BR-13） */
  async updateNode(
    tripId: number,
    nodeId: number,
    userId: number,
    input: UpdateNodeInput,
  ): Promise<{ node: TripNode; validation: ValidationResult }> {
    const { trip, role } = await this.requireEditable(tripId, userId);
    const node = await this.requireNode(tripId, nodeId);
    const travelers = this.travelerCount(trip);

    const oldCost = Number(node.cost_amount);
    const newCost = input.costAmount !== undefined ? Number(input.costAmount) : oldCost;
    await this.guardBudget(trip, newCost - oldCost, input.allowOverBudget, travelers);

    await this.editRepo.updateNode(nodeId, {
      name: input.name,
      startTime: input.startTime,
      durationMinutes: input.durationMinutes,
      costAmount: input.costAmount,
      reasonText: input.name ? `手动调整：${input.name}` : undefined,
    });
    await this.editRepo.recalcDayCost(Number(node.trip_day_id));

    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: role,
      changeType: input.startTime !== undefined || input.durationMinutes !== undefined ? 'node_time' : 'node_replace',
      targetNodeId: nodeId,
      before: { name: node.name, startTime: node.start_time, costAmount: node.cost_amount },
      after: { name: input.name ?? node.name, startTime: input.startTime ?? node.start_time, costAmount: input.costAmount ?? node.cost_amount },
    });

    const updated = await this.requireNode(tripId, nodeId);
    return {
      node: this.toTripNode(updated),
      validation: await this.validate(tripId, userId),
    };
  }

  async removeNode(tripId: number, nodeId: number, userId: number): Promise<ValidationResult> {
    const { role } = await this.requireEditable(tripId, userId);
    const node = await this.requireNode(tripId, nodeId);

    await this.editRepo.deleteNode(nodeId);
    await this.editRepo.recalcDayCost(Number(node.trip_day_id));
    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: role,
      changeType: 'node_remove',
      targetNodeId: nodeId,
      before: { name: node.name, costAmount: node.cost_amount },
    });

    return this.validate(tripId, userId);
  }

  /** 换一个：同城同类型候选 */
  async listCandidates(
    tripId: number,
    nodeId: number,
    userId: number,
    limit = 5,
  ): Promise<NodeCandidate[]> {
    const { trip } = await this.requireTrip(tripId, userId);
    const node = await this.requireNode(tripId, nodeId);
    const cityCode = await this.editRepo.findPoiCity(Number(node.poi_id ?? 0));
    if (!cityCode) return [];

    const travelers = this.travelerCount(trip);
    const currentCost = Number(node.cost_amount);
    // 排除本行程已用过的点位，避免同一天出现两个相同活动
    const usedNodes = await this.repo.listNodes(tripId);
    const usedPoiIds = usedNodes
      .map((item) => (item.poi_id === null ? null : Number(item.poi_id)))
      .filter((id): id is number => id !== null);

    const rows = await this.editRepo.listCandidates(
      cityCode,
      node.node_type,
      node.poi_id === null ? null : Number(node.poi_id),
      usedPoiIds,
      limit,
    );

    return rows.map((item) => ({
      ...item,
      budgetDelta: (Number(item.avgCost) * travelers - currentCost).toFixed(2),
    }));
  }

  /** 应用替换：保持原时段，时长取候选建议值 */
  async replaceNode(
    tripId: number,
    nodeId: number,
    userId: number,
    input: ReplaceNodeInput,
  ): Promise<{ node: TripNode; validation: ValidationResult }> {
    const { trip, role } = await this.requireEditable(tripId, userId);
    const node = await this.requireNode(tripId, nodeId);
    const poi = await this.editRepo.findPoi(input.poiId);
    if (!poi) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '候选内容不存在或已下架' });
    }

    const travelers = this.travelerCount(trip);
    const newCost = Number(poi.avg_cost ?? 0) * travelers;
    await this.guardBudget(trip, newCost - Number(node.cost_amount), input.allowOverBudget, travelers);

    const duration = Number(poi.suggested_minutes ?? node.duration_minutes ?? 90);
    const start = node.start_time?.slice(0, 5) ?? '09:00';
    const end = addMinutes(start, duration);

    await this.editRepo.replaceNode(nodeId, {
      dayId: Number(node.trip_day_id),
      poiId: Number(poi.id),
      name: poi.name,
      nodeType: poi.poi_type,
      startTime: start,
      endTime: end,
      durationMinutes: duration,
      costAmount: newCost.toFixed(2),
      transportMode: node.transport_mode,
      transportMinutes: node.transport_minutes,
      timeConfidence: this.confidence(poi.open_hours, start, end),
      reasonText: `已替换为 ${poi.name}`,
    });

    await this.editRepo.insertChangeLog({
      tripId,
      actorId: userId,
      actorRole: role,
      changeType: 'node_replace',
      targetNodeId: nodeId,
      before: { name: node.name, costAmount: node.cost_amount },
      after: { name: poi.name, costAmount: newCost.toFixed(2) },
    });

    const updated = await this.requireNode(tripId, nodeId);
    return {
      node: this.toTripNode(updated),
      validation: await this.validate(tripId, userId),
    };
  }

  /**
   * 校验：预算是否超、当天时间是否重叠。
   * 超支时一并返回实时计算的调整建议与默认勾选项（§13.3）；未超支不返回这两个字段。
   */
  async validate(tripId: number, userId: number): Promise<ValidationResult> {
    await this.requireTrip(tripId, userId);
    return this.budgetAdvisor.validate(tripId);
  }

  /**
   * 应用超预算调整（§10.4 / §13.4）。
   * 成员可删节点、调餐标、换交通；住宿降档由 BudgetAdvisorService 校验创建者身份。
   */
  async applyBudgetAdjust(
    tripId: number,
    userId: number,
    actionIds: string[],
  ): Promise<BudgetAdjustResult> {
    const { role } = await this.requireEditable(tripId, userId);
    const result = await this.budgetAdvisor.apply(tripId, actionIds, { userId, role });

    if (result.applied.length > 0) {
      await this.analytics.record({
        eventName: 'budget_adjusted',
        userId,
        tripId,
        props: { applied: result.applied.length, skipped: result.skipped.length, saving: result.saving },
      });
    }
    return result;
  }

  /**
   * BR-20：创建者注销时释放其行程。
   * 有成员 → 自动转交给最早加入的人；没人接手 → 归档为只读。
   * 由账号清理任务在匿名化之前调用（否则 owner_id 会指向已注销账号）。
   */
  async releaseOwnedTrips(userId: number): Promise<{ transferred: number; archived: number }> {
    const trips = await this.editRepo.listOwnedActiveTrips(userId);
    let transferred = 0;
    let archived = 0;

    for (const trip of trips) {
      const nextOwner = await this.editRepo.findNextOwner(trip.id);
      if (nextOwner !== null) {
        await this.editRepo.transferOwner(trip.id, nextOwner, userId);
        await this.editRepo.insertChangeLog({
          tripId: trip.id,
          actorId: userId,
          actorRole: 'owner',
          changeType: 'owner_transfer',
          before: { ownerId: userId },
          after: { ownerId: nextOwner, reason: 'creator_deactivated' },
        });
        transferred += 1;
        continue;
      }

      await this.editRepo.archive(trip.id);
      await this.editRepo.insertChangeLog({
        tripId: trip.id,
        actorId: userId,
        actorRole: 'owner',
        changeType: 'archive',
        after: { reason: 'no_member_to_take_over' },
      });
      archived += 1;
    }

    if (transferred > 0 || archived > 0) {
      this.logger.warn(
        `释放注销用户的行程 userId=${userId} 转交=${transferred} 归档=${archived}`,
      );
    }
    return { transferred, archived };
  }

  private async guardBudget(
    trip: { budget_amount: string },
    delta: number,
    allowOverBudget: boolean,
    travelers: number,
  ): Promise<void> {
    void travelers;
    if (delta <= 0 || allowOverBudget) return;
    throw new ConflictException({
      code: ErrorCode.OverBudget,
      message: '该修改会超出预算，请确认后重试',
      data: { budget: Number(trip.budget_amount).toFixed(2), delta: delta.toFixed(2) },
    });
  }

  /** 校验当前用户是行程成员（创建者或协作者），供清单等附属接口复用 */
  async assertMember(tripId: number, userId: number): Promise<void> {
    await this.requireTrip(tripId, userId);
  }

  private async requireTrip(tripId: number, userId: number) {
    const trip = await this.repo.findTrip(tripId);
    if (!trip) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    if (trip.status === 'draft' && Number(trip.owner_id) !== userId) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    const visible = await this.repo.isVisibleTo(tripId, userId);
    if (!visible) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程不存在' });
    }
    const role: MemberRole = Number(trip.owner_id) === userId ? 'owner' : 'member';
    return { trip, role };
  }

  /** 可编辑：草稿仅创建者；已归档/已删除不可改 */
  private async requireEditable(tripId: number, userId: number) {
    const { trip, role } = await this.requireTrip(tripId, userId);
    if (trip.status !== 'draft' && trip.status !== 'confirmed') {
      throw new ConflictException({
        code: ErrorCode.TripNotEditable,
        message: '当前行程不可编辑',
      });
    }
    return { trip, role };
  }

  private async requireNode(tripId: number, nodeId: number): Promise<NodeSnapshot> {
    const node = await this.editRepo.findNode(nodeId, tripId);
    if (!node) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '行程节点不存在' });
    }
    return node;
  }

  private travelerCount(trip: { travelers: Record<string, unknown> }): number {
    const travelers = trip.travelers as { adults?: number; children?: number; elders?: number };
    return (travelers.adults ?? 0) + (travelers.children ?? 0) + (travelers.elders ?? 0) || 1;
  }

  private confidence(openHours: string | null, start: string, end: string): 'verified' | 'estimate' {
    if (!openHours) return 'estimate';
    if (openHours.includes('全天')) return 'verified';
    const match = openHours.match(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/);
    if (!match) return 'estimate';
    const open = Number(match[1]) * 60 + Number(match[2]);
    const close = Number(match[3]) * 60 + Number(match[4]);
    return toMinutes(start) >= open && toMinutes(end) <= close ? 'verified' : 'estimate';
  }

  private toTripNode(node: NodeSnapshot): TripNode {
    return {
      id: Number(node.id),
      seq: 0,
      nodeType: node.node_type as NodeType,
      poiId: node.poi_id === null ? null : Number(node.poi_id),
      name: node.name,
      startTime: node.start_time?.slice(0, 5) ?? null,
      endTime: node.end_time?.slice(0, 5) ?? null,
      durationMinutes: node.duration_minutes === null ? null : Number(node.duration_minutes),
      costAmount: money(Number(node.cost_amount)),
      transportCost: money(Number(node.transport_cost)),
      transport:
        node.transport_mode === null
          ? null
          : { mode: node.transport_mode, minutes: Number(node.transport_minutes ?? 0) },
      timeConfidence: node.time_confidence as TimeConfidence,
      reasonText: node.reason_text,
      sourceType: 'manual' as NodeSource,
      isPendingInfo: false,
    };
  }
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
function toDateString(value: string | Date): string {
  return typeof value === 'string' ? value : value.toISOString().slice(0, 10);
}

/** pg 的 time 类型返回 HH:mm:ss，接口只暴露 HH:mm */
function trimTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null;
}

/**
 * 节点坐标：poi 的 numeric(9,6) 经 pg 返回字符串，必须转成数字再暴露。
 * 两列缺一即视为无坐标——缺半边时宁可不出坐标，也不能把 0 当经度（BR-21）。
 * 导出供单测直接覆盖边界，不必为了测这个去构造整个 TripService。
 */
export function toCoordinate(lat: string | null, lng: string | null): Coordinate | null {
  if (lat === null || lng === null) return null;

  const latValue = Number(lat);
  const lngValue = Number(lng);
  if (!Number.isFinite(latValue) || !Number.isFinite(lngValue)) return null;
  if (latValue < -90 || latValue > 90 || lngValue < -180 || lngValue > 180) return null;

  return { lat: latValue, lng: lngValue };
}