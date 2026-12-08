import { Injectable } from '@nestjs/common';
import type { Condition, ConstraintReport, MemberRole, NodeSource } from '@zhilv/contracts';
import type { PoolClient } from 'pg';
import { DbService } from '../../shared/db/db.module';

export interface PlannedNode {
  poiId: number | null;
  nodeType: 'sight' | 'food' | 'stay' | 'transport';
  name: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  costAmount: string;
  /** 到这一站的交通费用（06 §10.1 费率表算出，D15） */
  transportCost: string;
  transportMode: string | null;
  transportMinutes: number | null;
  timeConfidence: 'verified' | 'estimate';
  reasonText: string | null;
  /** system=系统排的点位；guide=攻略锚点（06 §9.4） */
  sourceType: NodeSource;
  /** 未核实锚点占位：价格与时间都是估算，页面标「待补全」 */
  isPendingInfo: boolean;
}

export interface PlannedDay {
  dayIndex: number;
  date: string;
  cityCode: string;
  cityName: string;
  segmentIndex: number;
  nodes: PlannedNode[];
  dayCost: string;
}

export interface PlannedSegment {
  cityCode: string;
  cityName: string;
  seq: number;
  startDate: string;
  endDate: string;
  days: number[];
}

export interface TripGraph {
  segments: PlannedSegment[];
  days: PlannedDay[];
  report: ConstraintReport;
}

/** 行程主表行；预算建议服务也要读，故导出 */
export interface TripRow {
  id: number;
  owner_id: number;
  title: string;
  status: string;
  input_source: string;
  start_date: Date;
  end_date: Date;
  day_count: number;
  city_count: number;
  travelers: Record<string, unknown>;
  budget_amount: string;
  budget_is_estimated: boolean;
  condition_snapshot: Condition;
  constraint_report: ConstraintReport;
  created_at: Date;
}

export interface SegmentRow {
  id: number;
  city_code: string;
  city_name: string;
  seq: number;
  start_date: Date;
  end_date: Date;
}

export interface DayRow {
  id: number;
  day_index: number;
  trip_date: string;
  city_label: string;
  city_segment_id: number;
  day_cost: string;
}

export interface NodeRow {
  id: number;
  trip_day_id: number;
  seq: number;
  node_type: string;
  poi_id: number | null;
  name: string;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  cost_amount: string;
  transport_cost: string;
  transport_mode: string | null;
  transport_minutes: number | null;
  time_confidence: string;
  reason_text: string | null;
  source_type: string;
  is_pending_info: boolean;
  cover_url: string | null;
  open_hours: string | null;
  address: string | null;
  avg_cost: string | null;
  lat: string | null;
  lng: string | null;
  tags: string[] | null;
}

/** 按天取封面的候选行 */
export interface CoverCandidateRow {
  poi_id: string;
  name: string;
  city_name: string;
  vendor_ref: string | null;
}

@Injectable()
export class TripRepository {
  constructor(private readonly db: DbService) {}

  /** 一次事务写入 trip → 城市段 → 天 → 节点（无外键，顺序由这里保证） */
  async createTripGraph(input: {
    ownerId: number;
    title: string;
    inputSource: string;
    condition: Condition;
    graph: TripGraph;
  }): Promise<number> {
    const { ownerId, title, inputSource, condition, graph } = input;

    return this.db.withTransaction(async (client: PoolClient) => {
      const endDate = addDays(condition.startDate, condition.dayCount - 1);

      const { rows: tripRows } = await client.query(
        `insert into trip (owner_id, title, status, input_source, start_date, end_date,
                           day_count, city_count, travelers, budget_amount, budget_is_estimated,
                           condition_snapshot, constraint_report)
         values ($1, $2, 'draft', $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb, $12::jsonb)
         returning id`,
        [
          ownerId,
          title,
          inputSource,
          condition.startDate,
          endDate,
          condition.dayCount,
          condition.destinations.length,
          JSON.stringify(condition.travelers),
          condition.budgetAmount,
          condition.budgetEstimated ?? false,
          JSON.stringify(condition),
          JSON.stringify(graph.report),
        ],
      );
      const tripId = Number((tripRows[0] as { id: number }).id);

      const segmentIds: number[] = [];
      for (const segment of graph.segments) {
        const { rows } = await client.query(
          `insert into trip_city_segment (trip_id, city_code, city_name, seq, start_date, end_date)
           values ($1, $2, $3, $4, $5, $6)
           returning id`,
          [tripId, segment.cityCode, segment.cityName, segment.seq, segment.startDate, segment.endDate],
        );
        segmentIds.push(Number((rows[0] as { id: number }).id));
      }

      for (const day of graph.days) {
        const { rows } = await client.query(
          `insert into trip_day (trip_id, day_index, trip_date, city_segment_id, city_label, day_cost)
           values ($1, $2, $3, $4, $5, $6)
           returning id`,
          [tripId, day.dayIndex, day.date, segmentIds[day.segmentIndex], day.cityName, day.dayCost],
        );
        const dayId = Number((rows[0] as { id: number }).id);

        let seq = 0;
        for (const node of day.nodes) {
          seq += 1;
          await client.query(
            `insert into trip_node (trip_id, trip_day_id, seq, node_type, poi_id, name,
                                    start_time, end_time, duration_minutes, cost_amount,
                                    transport_cost, transport_mode, transport_minutes,
                                    time_confidence, reason_text, source_type, is_pending_info)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
            [
              tripId,
              dayId,
              seq,
              node.nodeType,
              node.poiId,
              node.name,
              node.startTime,
              node.endTime,
              node.durationMinutes,
              node.costAmount,
              node.transportCost,
              node.transportMode,
              node.transportMinutes,
              node.timeConfidence,
              node.reasonText,
              node.sourceType,
              node.isPendingInfo,
            ],
          );
        }
      }

      return tripId;
    });
  }

  /**
   * 生成成功后把行程回填到攻略导入记录（§11.2）。
   * 写失败不影响行程本身：记录关联是辅助信息，失败只记日志交给上层。
   */
  async linkGuideImport(importId: number, tripId: number): Promise<void> {
    await this.db.query(`update guide_import set trip_id = $2 where id = $1 and trip_id is null`, [
      importId,
      tripId,
    ]);
  }

  async findTrip(tripId: number): Promise<TripRow | null> {
    const { rows } = await this.db.query(
      `select id, owner_id, title, status, input_source, start_date, end_date, day_count,
              city_count, travelers, budget_amount, budget_is_estimated,
              condition_snapshot, constraint_report, created_at
         from trip where id = $1 and status <> 'deleted'`,
      [tripId],
    );
    return (rows[0] as TripRow | undefined) ?? null;
  }

  async listSegments(tripId: number): Promise<SegmentRow[]> {
    const { rows } = await this.db.query(
      `select id, city_code, city_name, seq, start_date, end_date
         from trip_city_segment where trip_id = $1 order by seq asc`,
      [tripId],
    );
    return rows as SegmentRow[];
  }

  async listDays(tripId: number): Promise<DayRow[]> {
    const { rows } = await this.db.query(
      `select id, day_index, trip_date, city_label, city_segment_id, day_cost
         from trip_day where trip_id = $1 order by day_index asc`,
      [tripId],
    );
    return rows as DayRow[];
  }

  async listNodes(tripId: number): Promise<NodeRow[]> {
    const { rows } = await this.db.query(
      `select n.id, n.trip_day_id, n.seq, n.node_type, n.poi_id, n.name,
              n.start_time, n.end_time, n.duration_minutes, n.cost_amount,
              n.transport_cost, n.transport_mode, n.transport_minutes, n.time_confidence,
              n.reason_text, n.source_type, n.is_pending_info,
              p.cover_url, p.open_hours, p.address, p.avg_cost::text as avg_cost,
              p.lat::text as lat, p.lng::text as lng,
              coalesce(
                (select array_agg(t.name order by t.name)
                   from poi_tag pt join tag t on t.id = pt.tag_id
                  where pt.poi_id = p.id),
                '{}'
              ) as tags
         from trip_node n
         left join poi p on p.id = n.poi_id
        where n.trip_id = $1
        order by n.trip_day_id asc, n.seq asc`,
      [tripId],
    );
    return rows as NodeRow[];
  }

  /**
   * 某一天里「没有自有封面」的节点，用于按天实时取高德图（设计 08：只展示，不落库）。
   * 只取可见点位；下架或攻略占位节点（poi_id 为空）不参与。
   */
  async listCoverCandidates(tripId: number, dayId: number, limit: number): Promise<CoverCandidateRow[]> {
    const { rows } = await this.db.query(
      `select n.poi_id, p.name, d.name as city_name, p.vendor_ref
         from trip_node n
         join trip_day td on td.id = n.trip_day_id
         join poi p on p.id = n.poi_id
         join destination d on d.id = p.destination_id
        where n.trip_day_id = $1
          and td.trip_id = $2
          and p.status = 'visible'
          and (p.cover_url is null or p.cover_url = '')
        order by n.seq asc
        limit $3`,
      [dayId, tripId, limit],
    );
    return rows as CoverCandidateRow[];
  }

  /** 创建者 + 未移除的成员 */
  async listMembers(tripId: number) {
    const { rows } = await this.db.query(
      `select t.owner_id as user_id, 'owner' as role, coalesce(u.nickname, '旅行者') as nickname
         from trip t
         left join app_user u on u.id = t.owner_id
        where t.id = $1
       union all
       select m.user_id, m.role, coalesce(u.nickname, '旅行者') as nickname
         from trip_member m
         left join app_user u on u.id = m.user_id
        where m.trip_id = $1
          and m.removed_at is null
          and m.user_id <> (select owner_id from trip where id = $1)`,
      [tripId],
    );
    return (rows as Array<{ user_id: number; role: MemberRole; nickname: string }>).map((row) => ({
      userId: Number(row.user_id),
      role: row.role,
      nickname: row.nickname,
    }));
  }

  async listTripsOfUser(userId: number, limit: number) {
    const { rows } = await this.db.query(
      `select t.id, t.title, t.status, t.start_date, t.end_date, t.day_count, t.budget_amount,
              coalesce((select sum(n.cost_amount + n.transport_cost) from trip_node n where n.trip_id = t.id), 0)::text as spent,
              (select string_agg(distinct td.city_label, ' · ') from trip_day td where td.trip_id = t.id) as cities
         from trip t
        where t.status <> 'deleted'
          and (t.owner_id = $1 or exists (
                select 1 from trip_member m
                 where m.trip_id = t.id and m.user_id = $1 and m.removed_at is null))
        order by t.start_date desc, t.id desc
        limit $2`,
      [userId, limit],
    );
    return rows;
  }

  /** 已删除且在可恢复期内、当前用户是创建者的行程 */
  async listDeletedTrips(userId: number, limit: number) {
    const { rows } = await this.db.query(
      `select t.id, t.title, t.start_date, t.day_count, t.deleted_at, t.purge_after,
              ceil(extract(epoch from (t.purge_after - now())) / 86400)::int as days_left
         from trip t
        where t.status = 'deleted'
          and t.owner_id = $1
          and t.purge_after > now()
        order by t.deleted_at desc
        limit $2`,
      [userId, limit],
    );
    return rows;
  }

  async isVisibleTo(tripId: number, userId: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `select 1 from trip t
        where t.id = $1 and t.status <> 'deleted'
          and (t.owner_id = $2 or exists (
                select 1 from trip_member m where m.trip_id = t.id and m.user_id = $2 and m.removed_at is null))
        limit 1`,
      [tripId, userId],
    );
    return rows.length > 0;
  }

  /** 首页：最近行程摘要 */
  async listRecentTrips(userId: number, limit: number) {
    const { rows } = await this.db.query(
      `select t.id, t.title, t.status, t.start_date, t.day_count, t.budget_amount,
              coalesce((select sum(n.cost_amount + n.transport_cost) from trip_node n where n.trip_id = t.id), 0)::text as spent
         from trip t
        where t.status <> 'deleted'
          and (t.owner_id = $1 or exists (
                select 1 from trip_member m
                 where m.trip_id = t.id and m.user_id = $1 and m.removed_at is null))
        order by t.start_date desc, t.id desc
        limit $2`,
      [userId, limit],
    );

    return (rows as Array<{
      id: number;
      title: string;
      status: string;
      start_date: Date;
      day_count: number;
      budget_amount: string;
      spent: string;
    }>).map((row) => ({
      id: Number(row.id),
      title: row.title,
      status: row.status,
      startDate: toDateString(row.start_date),
      dayCount: Number(row.day_count),
      spentAmount: Number(row.spent).toFixed(2),
      budgetAmount: Number(row.budget_amount).toFixed(2),
    }));
  }

  /** 首页：最近一次非空条件快照 */
  async findLastCondition(userId: number): Promise<Condition | null> {
    const { rows } = await this.db.query(
      `select t.condition_snapshot
         from trip t
        where t.status <> 'deleted'
          and (t.owner_id = $1 or exists (
                select 1 from trip_member m
                 where m.trip_id = t.id and m.user_id = $1 and m.removed_at is null))
          and t.condition_snapshot <> '{}'::jsonb
        order by t.updated_at desc
        limit 1`,
      [userId],
    );
    if (rows.length === 0) return null;
    return (rows[0] as { condition_snapshot: Condition }).condition_snapshot;
  }
}

function toDateString(value: string | Date): string {
  return typeof value === 'string' ? value : value.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
