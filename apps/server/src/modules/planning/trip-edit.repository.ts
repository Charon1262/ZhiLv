import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../shared/db/db.module';
import type { NodeCandidate, TripChangeEntry } from '@zhilv/contracts';

export interface NodeSnapshot {
  id: number;
  trip_day_id: number;
  node_type: string;
  poi_id: number | null;
  name: string;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  cost_amount: string;
  /** 到这一站的交通费用，见 06 §10.1 */
  transport_cost: string;
  transport_mode: string | null;
  transport_minutes: number | null;
  time_confidence: string;
  reason_text: string | null;
}

interface NodeInput {
  name: string;
  nodeType: string;
  poiId: number | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  costAmount: string;
  transportMode: string | null;
  transportMinutes: number | null;
  timeConfidence: string;
  reasonText: string | null;
}

/**
 * 行程编辑相关写操作。
 * 与 TripRepository（读）分开，避免单文件过长，也便于后续拆出 M08 服务。
 */
@Injectable()
export class TripEditRepository {
  constructor(private readonly db: DbService) {}

  async updateTitle(tripId: number, title: string): Promise<void> {
    await this.db.query(`update trip set title = $2, updated_at = now() where id = $1`, [
      tripId,
      title,
    ]);
  }

  /** 草稿转正式（BR-18：转正式后才能邀请成员） */
  async confirmTrip(tripId: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update trip set status = 'confirmed', saved_at = now(), updated_at = now()
        where id = $1 and status = 'draft'`,
      [tripId],
    );
    return (rowCount ?? 0) > 0;
  }

  /** 软删除：30 天后由清理任务物理删除（Q8） */
  /** 恢复软删除：清掉删除标记，回到草稿态（原确认状态无法还原，草稿最保守） */
  async restore(tripId: number): Promise<void> {
    await this.db.query(
      `update trip
          set status = case when saved_at is null then 'draft' else 'confirmed' end,
              deleted_at = null,
              purge_after = null,
              updated_at = now()
        where id = $1 and status = 'deleted'`,
      [tripId],
    );
  }

  async softDelete(tripId: number): Promise<void> {
    await this.db.query(
      `update trip
          set status = 'deleted',
              deleted_at = now(),
              purge_after = now() + interval '30 days',
              updated_at = now()
        where id = $1`,
      [tripId],
    );
  }

  async findNode(nodeId: number, tripId: number): Promise<NodeSnapshot | null> {
    const { rows } = await this.db.query(
      `select id, trip_day_id, node_type, poi_id, name, start_time, end_time,
              duration_minutes, cost_amount, transport_cost, transport_mode, transport_minutes,
              time_confidence, reason_text
         from trip_node where id = $1 and trip_id = $2`,
      [nodeId, tripId],
    );
    return (rows[0] as NodeSnapshot | undefined) ?? null;
  }

  async updateNode(
    nodeId: number,
    patch: {
      name?: string;
      startTime?: string;
      durationMinutes?: number;
      costAmount?: string;
      reasonText?: string | null;
    },
  ): Promise<void> {
    const endTime =
      patch.startTime !== undefined && patch.durationMinutes !== undefined
        ? addMinutes(patch.startTime, patch.durationMinutes)
        : undefined;

    await this.db.query(
      `update trip_node
          set name = coalesce($2, name),
              start_time = coalesce($3::time, start_time),
              end_time = coalesce($4::time, end_time),
              duration_minutes = coalesce($5, duration_minutes),
              cost_amount = coalesce($6::numeric, cost_amount),
              reason_text = coalesce($7, reason_text),
              updated_at = now()
        where id = $1`,
      [
        nodeId,
        patch.name ?? null,
        patch.startTime ?? null,
        endTime ?? null,
        patch.durationMinutes ?? null,
        patch.costAmount ?? null,
        patch.reasonText ?? null,
      ],
    );
  }

  async deleteNode(nodeId: number): Promise<void> {
    await this.db.query(`delete from trip_node where id = $1`, [nodeId]);
  }

  /** 用候选点位替换节点，并重算当天费用 */
  async replaceNode(nodeId: number, poi: NodeInput & { dayId: number }): Promise<void> {
    // 这里刻意不改 transport_cost：替换只换「这一站去哪」，上一站到这一站的交通方式与耗时
    // 仍沿用原值（见下方 recalcDayCost 口径）；需要改交通方式时由预算调整的
    // 「交通降级」显式调用 updateNodeTransport，避免两个入口各自算一遍费率。
    await this.db.query(
      `update trip_node
          set poi_id = $2, name = $3, node_type = $4, start_time = $5::time, end_time = $6::time,
              duration_minutes = $7, cost_amount = $8, transport_mode = $9,
              transport_minutes = $10, time_confidence = $11, reason_text = $12,
              updated_at = now()
        where id = $1`,
      [
        nodeId,
        poi.poiId,
        poi.name,
        poi.nodeType,
        poi.startTime,
        poi.endTime,
        poi.durationMinutes,
        poi.costAmount,
        poi.transportMode,
        poi.transportMinutes,
        poi.timeConfidence,
        poi.reasonText,
      ],
    );
    await this.recalcDayCost(poi.dayId);
  }

  /** 交通降级：只改交通方式与这一段的费用（预算调整的 change_transport 动作） */
  async updateNodeTransport(
    nodeId: number,
    input: { mode: string; transportCost: string },
  ): Promise<void> {
    await this.db.query(
      `update trip_node
          set transport_mode = $2, transport_cost = $3::numeric, updated_at = now()
        where id = $1`,
      [nodeId, input.mode, input.transportCost],
    );
  }

  /** 当天费用与预算同口径：节点费用 + 交通费用（06 §10.2） */
  async recalcDayCost(dayId: number): Promise<void> {
    await this.db.query(
      `update trip_day
          set day_cost = coalesce(
                (select sum(cost_amount + transport_cost) from trip_node where trip_day_id = $1), 0)
        where id = $1`,
      [dayId],
    );
  }

  async recalcAllDayCosts(tripId: number): Promise<void> {
    await this.db.query(
      `update trip_day d
          set day_cost = coalesce(
                (select sum(n.cost_amount + n.transport_cost) from trip_node n where n.trip_day_id = d.id), 0)
        where d.trip_id = $1`,
      [tripId],
    );
  }

  /** 换一个的候选：同城同类型、排除当前点位 */
  async listCandidates(
    cityCode: string,
    poiType: string,
    excludePoiId: number | null,
    excludePoiIds: number[],
    limit: number,
  ): Promise<NodeCandidate[]> {
    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, p.suggested_minutes, p.avg_cost
         from poi p
         join destination d on d.id = p.destination_id
        where d.city_code = $1
          and p.poi_type = $2
          and p.status = 'visible'
          and ($3::bigint is null or p.id <> $3)
          and not (p.id = any($4::bigint[]))
        order by p.avg_cost asc, p.id asc
        limit $5`,
      [cityCode, poiType, excludePoiId, excludePoiIds, limit],
    );
    return (rows as Array<{
      id: number;
      name: string;
      poi_type: string;
      suggested_minutes: number;
      avg_cost: string;
    }>).map((row) => ({
      poiId: Number(row.id),
      name: row.name,
      poiType: row.poi_type,
      suggestedMinutes: Number(row.suggested_minutes ?? 90),
      avgCost: Number(row.avg_cost ?? 0).toFixed(2),
      budgetDelta: '0.00',
    }));
  }

  async findPoiCity(poiId: number): Promise<string | null> {
    const { rows } = await this.db.query(
      `select d.city_code from poi p join destination d on d.id = p.destination_id where p.id = $1`,
      [poiId],
    );
    return rows.length > 0 ? (rows[0] as { city_code: string }).city_code : null;
  }

  async findPoi(poiId: number) {
    const { rows } = await this.db.query(
      `select id, name, poi_type, open_hours, suggested_minutes, avg_cost
         from poi where id = $1 and status = 'visible'`,
      [poiId],
    );
    return (rows[0] as
      | {
          id: number;
          name: string;
          poi_type: string;
          open_hours: string | null;
          suggested_minutes: number | null;
          avg_cost: string | null;
        }
      | undefined) ?? null;
  }

  async insertChangeLog(input: {
    tripId: number;
    actorId: number;
    actorRole: string;
    changeType: string;
    targetNodeId?: number | null;
    source?: 'manual' | 'assistant';
    before?: unknown;
    after?: unknown;
  }): Promise<void> {
    await this.db.query(
      `insert into trip_change_log (trip_id, actor_id, actor_role, change_type, target_node_id,
                                    source, before_data, after_data)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
      [
        input.tripId,
        input.actorId,
        input.actorRole,
        input.changeType,
        input.targetNodeId ?? null,
        input.source ?? 'manual',
        input.before === undefined ? null : JSON.stringify(input.before),
        input.after === undefined ? null : JSON.stringify(input.after),
      ],
    );
  }

  async listChangeLogs(tripId: number, limit: number): Promise<TripChangeEntry[]> {
    const { rows } = await this.db.query(
      `select id, change_type, actor_id, actor_role, source, target_node_id,
              before_data, after_data, created_at
         from trip_change_log
        where trip_id = $1
        order by created_at desc, id desc
        limit $2`,
      [tripId, limit],
    );
    return (rows as Array<{
      id: number;
      change_type: string;
      actor_id: number;
      actor_role: string;
      source: string;
      target_node_id: number | null;
      before_data: Record<string, unknown> | null;
      after_data: Record<string, unknown> | null;
      created_at: Date;
    }>).map((row) => ({
      id: Number(row.id),
      changeType: row.change_type,
      actorId: Number(row.actor_id),
      actorRole: row.actor_role,
      source: row.source,
      targetNodeId: row.target_node_id === null ? null : Number(row.target_node_id),
      before: row.before_data,
      after: row.after_data,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /** 该用户作为创建者、仍在流转中的行程（BR-20 清理用） */
  async listOwnedActiveTrips(userId: number) {
    const { rows } = await this.db.query(
      `select id, title, status from trip
        where owner_id = $1 and status in ('draft', 'confirmed')
        order by id asc`,
      [userId],
    );
    return rows as Array<{ id: number; title: string; status: string }>;
  }

  /** 最早加入的成员（无人接手时用于自动转交） */
  async findNextOwner(tripId: number): Promise<number | null> {
    const { rows } = await this.db.query(
      `select user_id from trip_member
        where trip_id = $1 and removed_at is null
        order by joined_at asc, id asc
        limit 1`,
      [tripId],
    );
    return rows.length > 0 ? Number((rows[0] as { user_id: number }).user_id) : null;
  }

  /** 转交：改 owner_id，把新 owner 从成员表移除，把原 owner 落成成员 */
  async transferOwner(tripId: number, newOwnerId: number, oldOwnerId: number): Promise<void> {
    await this.db.withTransaction(async (client: PoolClient) => {
      await client.query(`update trip set owner_id = $2, updated_at = now() where id = $1`, [
        tripId,
        newOwnerId,
      ]);
      await client.query(`delete from trip_member where trip_id = $1 and user_id = $2`, [
        tripId,
        newOwnerId,
      ]);
      await client.query(
        `insert into trip_member (trip_id, user_id, role, joined_at, removed_at)
         values ($1, $2, 'member', now(), null)
         on conflict (trip_id, user_id)
         do update set removed_at = null, role = 'member', joined_at = now()`,
        [tripId, oldOwnerId],
      );
    });
  }

  /** 无主归档：只读，成员可复制为新行程 */
  async archive(tripId: number): Promise<void> {
    await this.db.query(
      `update trip set status = 'archived', archived_at = now(), updated_at = now()
        where id = $1 and status in ('draft', 'confirmed')`,
      [tripId],
    );
  }
  /** 复制行程：只复制内容，不带成员与合作关系（BR-20） */
  async copyTrip(sourceTripId: number, ownerId: number, title: string): Promise<number> {
    return this.db.withTransaction(async (client: PoolClient) => {
      const { rows: tripRows } = await client.query(
        `insert into trip (owner_id, title, status, input_source, start_date, end_date,
                           day_count, city_count, travelers, budget_amount, budget_is_estimated,
                           condition_snapshot, constraint_report)
         select $2, $3, 'draft', input_source, start_date, end_date,
                day_count, city_count, travelers, budget_amount, budget_is_estimated,
                condition_snapshot, constraint_report
           from trip where id = $1
         returning id`,
        [sourceTripId, ownerId, title],
      );
      const newTripId = Number((tripRows[0] as { id: number }).id);

      const { rows: segments } = await client.query(
        `select id, city_code, city_name, seq, start_date, end_date
           from trip_city_segment where trip_id = $1 order by seq`,
        [sourceTripId],
      );
      void segments;

      const segmentMap = new Map<number, number>();
      for (const segment of segments as Array<{
        id: number;
        city_code: string;
        city_name: string;
        seq: number;
        start_date: string;
        end_date: string;
      }>) {
        const { rows } = await client.query(
          `insert into trip_city_segment (trip_id, city_code, city_name, seq, start_date, end_date)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [newTripId, segment.city_code, segment.city_name, segment.seq, segment.start_date, segment.end_date],
        );
        segmentMap.set(Number(segment.id), Number((rows[0] as { id: number }).id));
      }

      const { rows: days } = await client.query(
        `select id, day_index, trip_date, city_segment_id, city_label, day_cost
           from trip_day where trip_id = $1 order by day_index`,
        [sourceTripId],
      );

      for (const day of days as Array<{
        id: number;
        day_index: number;
        trip_date: string;
        city_segment_id: number;
        city_label: string;
        day_cost: string;
      }>) {
        const { rows } = await client.query(
          `insert into trip_day (trip_id, day_index, trip_date, city_segment_id, city_label, day_cost)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [
            newTripId,
            day.day_index,
            day.trip_date,
            segmentMap.get(Number(day.city_segment_id)) ?? null,
            day.city_label,
            day.day_cost,
          ],
        );
        const newDayId = Number((rows[0] as { id: number }).id);

        const { rows: nodes } = await client.query(
          `select seq, node_type, poi_id, name, start_time, end_time, duration_minutes,
                  cost_amount, transport_cost, transport_mode, transport_minutes, time_confidence,
                  reason_text, source_type, is_pending_info
             from trip_node where trip_day_id = $1 order by seq`,
          [day.id],
        );
        for (const node of nodes as Array<Record<string, unknown>>) {
          await client.query(
            `insert into trip_node (trip_id, trip_day_id, seq, node_type, poi_id, name,
                                    start_time, end_time, duration_minutes, cost_amount,
                                    transport_cost, transport_mode, transport_minutes, time_confidence,
                                    reason_text, source_type, is_pending_info)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
            [
              newTripId,
              newDayId,
              node.seq,
              node.node_type,
              node.poi_id,
              node.name,
              node.start_time,
              node.end_time,
              node.duration_minutes,
              node.cost_amount,
              node.transport_cost,
              node.transport_mode,
              node.transport_minutes,
              node.time_confidence,
              node.reason_text,
              node.source_type,
              node.is_pending_info,
            ],
          );
        }
      }

      return newTripId;
    });
  }
}

function addMinutes(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = hour * 60 + minute + minutes;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
