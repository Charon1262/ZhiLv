/**
 * 景点介绍的选点、草稿与审核落库。
 * 设计见 docs/design/08.景点图文补全设计.md §6.4 / §7.2 / §12。
 * 所有 SQL 均参数化，禁止拼接。
 */

import { Injectable } from '@nestjs/common';
import type { AdminIntroRow, IntroStatus } from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';

/** 批量生成的选点结果，字段与 intro.prompt 的输入一一对应 */
export interface IntroCandidate {
  id: number;
  name: string;
  poiType: string;
  address: string | null;
  openHours: string | null;
  avgCost: string | null;
  suggestedMinutes: number | null;
  cityName: string;
  tags: string[];
}

/** 审核前的现状快照，用于乐观锁与取最终文本 */
export interface IntroReviewTarget {
  id: number;
  name: string;
  status: string;
  intro: string | null;
  introDraft: string | null;
  introStatus: IntroStatus;
}

interface IntroRow {
  id: number;
  name: string;
  poi_type: string;
  address: string | null;
  open_hours: string | null;
  avg_cost: string | null;
  suggested_minutes: number | null;
  city_name: string;
  tags: string[] | null;
}

@Injectable()
export class IntroRepository {
  constructor(private readonly db: DbService) {}

  /**
   * 取某城市待补介绍的点位（只做 sight，见设计 §16.2 Q1）。
   * includeApproved 为 true 时才把已上线点位纳入重写，此时线上值保留到新稿通过。
   */
  async listCandidates(
    destinationId: number,
    limit: number,
    includeApproved: boolean,
  ): Promise<IntroCandidate[]> {
    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, p.address, p.open_hours, p.avg_cost, p.suggested_minutes,
              d.name as city_name,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags
         from poi p
         join destination d on d.id = p.destination_id
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
        where p.destination_id = $1
          and p.status = 'visible'
          and p.poi_type = 'sight'
          and p.intro_status in ('none', 'rejected')
          and ($3::boolean or p.intro is null)
        group by p.id, d.name
        order by p.completeness_score desc, p.id asc
        limit $2`,
      [destinationId, limit, includeApproved],
    );

    return (rows as IntroRow[]).map((row) => ({
      id: Number(row.id),
      name: row.name,
      poiType: row.poi_type,
      address: row.address ?? null,
      openHours: row.open_hours ?? null,
      avgCost: row.avg_cost === null ? null : String(row.avg_cost),
      suggestedMinutes: row.suggested_minutes === null ? null : Number(row.suggested_minutes),
      cityName: row.city_name,
      tags: row.tags ?? [],
    }));
  }

  /** 写草稿并置为待审；线上 intro 一律不动（设计 §7.1） */
  async saveDraft(poiId: number, text: string): Promise<void> {
    await this.db.query(
      `update poi
          set intro_draft = $2,
              intro_status = 'pending',
              intro_generated_at = now(),
              updated_at = now()
        where id = $1`,
      [poiId, text],
    );
  }

  async findReviewTarget(poiId: number): Promise<IntroReviewTarget | null> {
    const { rows } = await this.db.query(
      `select id, name, status, intro, intro_draft, intro_status from poi where id = $1`,
      [poiId],
    );
    const row = rows[0] as
      | {
          id: number;
          name: string;
          status: string;
          intro: string | null;
          intro_draft: string | null;
          intro_status: IntroStatus;
        }
      | undefined;
    if (!row) return null;

    return {
      id: Number(row.id),
      name: row.name,
      status: row.status,
      intro: row.intro ?? null,
      introDraft: row.intro_draft ?? null,
      introStatus: row.intro_status,
    };
  }

  /**
   * 审核通过：上线文本 + 清空草稿，并在人工改写时留痕。
   * 两条写操作同一事务，避免出现「intro 已上线但来源没记上」的中间态。
   */
  async approve(
    poiId: number,
    text: string,
    adminId: number,
    manualEdited: boolean,
  ): Promise<void> {
    await this.db.withTransaction(async (client) => {
      await client.query(
        `update poi
            set intro = $2,
                intro_draft = null,
                intro_status = 'none',
                intro_reviewed_by = $3,
                intro_reviewed_at = now(),
                updated_at = now()
          where id = $1`,
        [poiId, text, adminId],
      );

      if (manualEdited) {
        await client.query(
          `insert into poi_field_source (poi_id, field_name, manual_value, calibrated_by, calibrated_at, updated_at)
           values ($1, 'intro', $2, $3, now(), now())
           on conflict (poi_id, field_name) do update
             set manual_value = excluded.manual_value, calibrated_by = excluded.calibrated_by,
                 calibrated_at = excluded.calibrated_at, updated_at = now()`,
          [poiId, text, adminId],
        );
      }
    });
  }

  /** 审核驳回：保留草稿供人工改写后再审 */
  async reject(poiId: number, adminId: number): Promise<void> {
    await this.db.query(
      `update poi
          set intro_status = 'rejected',
              intro_reviewed_by = $2,
              intro_reviewed_at = now(),
              updated_at = now()
        where id = $1`,
      [poiId, adminId],
    );
  }

  /** 后台审核列表；列表与总数共用同一过滤条件，避免两边口径不一致 */
  async listIntros(
    status: IntroStatus,
    destinationId: number | undefined,
    page: number,
    pageSize: number,
  ): Promise<{ items: AdminIntroRow[]; total: number }> {
    const offset = (page - 1) * pageSize;

    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, d.name as destination_name,
              p.intro_draft, p.intro, p.intro_status, p.intro_generated_at
         from poi p
         join destination d on d.id = p.destination_id
        where p.intro_status = $1
          and ($2::bigint is null or p.destination_id = $2)
        order by p.intro_generated_at desc nulls last, p.id asc
        limit $3 offset $4`,
      [status, destinationId ?? null, pageSize, offset],
    );

    const { rows: countRows } = await this.db.query(
      `select count(*)::int as total
         from poi p
        where p.intro_status = $1
          and ($2::bigint is null or p.destination_id = $2)`,
      [status, destinationId ?? null],
    );

    const items = (
      rows as Array<{
        id: number;
        name: string;
        poi_type: string;
        destination_name: string;
        intro_draft: string | null;
        intro: string | null;
        intro_status: IntroStatus;
        intro_generated_at: Date | null;
      }>
    ).map((row) => ({
      poiId: Number(row.id),
      name: row.name,
      poiType: row.poi_type,
      destinationName: row.destination_name,
      draft: row.intro_draft ?? null,
      intro: row.intro ?? null,
      introStatus: row.intro_status,
      generatedAt: row.intro_generated_at ? row.intro_generated_at.toISOString() : null,
    }));

    return { items, total: Number((countRows[0] as { total: number }).total ?? 0) };
  }
}
