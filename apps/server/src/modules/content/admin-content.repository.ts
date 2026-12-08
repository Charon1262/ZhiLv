import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type {
  AdminDestinationRow,
  AdminIntroFilter,
  AdminIssueRow,
  AdminPoiDetail,
  AdminPoiRow,
  PoiFieldSourceItem,
  SyncBatchRow,
} from '@zhilv/contracts';

/**
 * 介绍状态筛选的 SQL 片段。
 * 取值来自契约里的封闭枚举，不拼接外部输入，因此可以直接内联；
 * 「已上线」在库里没有独立状态，等价于 `intro is not null`。
 */
function introFilterSql(filter: AdminIntroFilter | undefined): string {
  switch (filter) {
    case 'pending':
      return `p.intro_status = 'pending'`;
    case 'rejected':
      return `p.intro_status = 'rejected'`;
    case 'none':
      return `p.intro_status = 'none' and p.intro is null`;
    case 'approved':
      return `p.intro is not null`;
    default:
      return 'true';
  }
}

/** 可人工校准的字段与 poi 列名映射（BR-05 的白名单） */
export const CALIBRATABLE_FIELDS: Record<string, string> = {
  name: 'name',
  address: 'address',
  open_hours: 'open_hours',
  suggested_minutes: 'suggested_minutes',
  avg_cost: 'avg_cost',
  cover_url: 'cover_url',
};

@Injectable()
export class AdminContentRepository {
  constructor(private readonly db: DbService) {}

  /* ----------------------------- 目的地 ----------------------------- */

  async listDestinations(): Promise<AdminDestinationRow[]> {
    const { rows } = await this.db.query(
      `select d.id, d.city_code, d.name, d.province, d.status, d.is_hot, d.sort_order,
              count(p.id) filter (where p.status = 'visible') as poi_count
         from destination d
         left join poi p on p.destination_id = d.id
        group by d.id
        order by d.sort_order asc, d.id asc`,
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      cityCode: String(row.city_code),
      name: String(row.name),
      province: (row.province as string | null) ?? null,
      status: String(row.status),
      isHot: Boolean(row.is_hot),
      sortOrder: Number(row.sort_order),
      poiCount: Number(row.poi_count ?? 0),
    }));
  }

  async createDestination(input: {
    cityCode: string;
    name: string;
    province?: string;
    intro?: string;
  }): Promise<number> {
    const { rows } = await this.db.query(
      `insert into destination (city_code, name, province, intro, status, is_hot, sort_order)
       values ($1, $2, $3, $4, 'open', false, 100) returning id`,
      [input.cityCode, input.name, input.province ?? null, input.intro ?? null],
    );
    return Number((rows[0] as { id: number }).id);
  }

  async updateDestination(
    id: number,
    patch: {
      name?: string;
      intro?: string | null;
      coverUrl?: string | null;
      status?: string;
      isHot?: boolean;
      sortOrder?: number;
    },
  ): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update destination
          set name = coalesce($2, name),
              intro = case when $3::boolean then $4 else intro end,
              cover_url = case when $5::boolean then $6 else cover_url end,
              status = coalesce($7, status),
              is_hot = coalesce($8, is_hot),
              sort_order = coalesce($9, sort_order),
              updated_at = now()
        where id = $1`,
      [
        id,
        patch.name ?? null,
        patch.intro !== undefined,
        patch.intro ?? null,
        patch.coverUrl !== undefined,
        patch.coverUrl ?? null,
        patch.status ?? null,
        patch.isHot ?? null,
        patch.sortOrder ?? null,
      ],
    );
    return (rowCount ?? 0) > 0;
  }

  /* ------------------------------- 内容 ------------------------------- */

  async listPois(params: {
    destinationId?: number;
    poiType?: string;
    status?: string;
    introStatus?: AdminIntroFilter;
    keyword?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: AdminPoiRow[]; total: number }> {
    const offset = (params.page - 1) * params.pageSize;
    const where = `where ($1::bigint is null or p.destination_id = $1)
                     and ($2::text is null or p.poi_type = $2)
                     and ($3::text is null or p.status = $3)
                     and ($4::text is null or p.name ilike '%' || $4 || '%')
                     and (${introFilterSql(params.introStatus)})`;

    const { rows } = await this.db.query(
      `select p.id, p.destination_id, d.name as destination_name, p.poi_type, p.name, p.address,
              p.open_hours, p.suggested_minutes, p.avg_cost, p.status, p.last_synced_at,
              p.intro, p.intro_draft, p.intro_status,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags,
              coalesce(array_agg(distinct fs.field_name) filter (where fs.manual_value is not null), '{}') as calibrated,
              (select count(*) from content_issue ci where ci.poi_id = p.id and ci.status = 'open')::int as open_issues
         from poi p
         join destination d on d.id = p.destination_id
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
         left join poi_field_source fs on fs.poi_id = p.id
         ${where}
        group by p.id, d.name
        order by p.id desc
        limit $5 offset $6`,
      [params.destinationId ?? null, params.poiType ?? null, params.status ?? null, params.keyword ?? null, params.pageSize, offset],
    );

    const { rows: countRows } = await this.db.query(
      `select count(*)::int as total from poi p ${where}`,
      [params.destinationId ?? null, params.poiType ?? null, params.status ?? null, params.keyword ?? null],
    );

    const items = (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      destinationId: Number(row.destination_id),
      destinationName: String(row.destination_name),
      poiType: String(row.poi_type),
      name: String(row.name),
      address: (row.address as string | null) ?? null,
      openHours: (row.open_hours as string | null) ?? null,
      suggestedMinutes: row.suggested_minutes === null ? null : Number(row.suggested_minutes),
      avgCost: Number(row.avg_cost ?? 0).toFixed(2),
      status: String(row.status),
      tags: (row.tags as string[]) ?? [],
      calibratedFields: (row.calibrated as string[]) ?? [],
      openIssues: Number(row.open_issues ?? 0),
      lastSyncedAt: row.last_synced_at ? (row.last_synced_at as Date).toISOString() : null,
      intro: ((row.intro as string | null) ?? '').trim() || null,
      introDraft: ((row.intro_draft as string | null) ?? '').trim() || null,
      introStatus: String(row.intro_status ?? 'none') as AdminPoiRow['introStatus'],
    }));

    return { items, total: Number((countRows[0] as { total: number }).total ?? 0) };
  }

  async findPoiDetail(poiId: number): Promise<AdminPoiDetail | null> {
    const { rows } = await this.db.query(
      `select p.id, p.destination_id, d.name as destination_name, p.poi_type, p.name, p.address,
              p.open_hours, p.suggested_minutes, p.avg_cost, p.status, p.cover_url, p.extra,
              p.last_synced_at, p.intro, p.intro_draft, p.intro_status,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags
         from poi p
         join destination d on d.id = p.destination_id
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
        where p.id = $1
        group by p.id, d.name`,
      [poiId],
    );
    if (rows.length === 0) return null;
    const row = rows[0] as Record<string, unknown>;

    const [sources, links, issues] = await Promise.all([
      this.listFieldSources(poiId),
      this.listLinks(poiId),
      this.listIssuesOfPoi(poiId),
    ]);

    return {
      id: Number(row.id),
      destinationId: Number(row.destination_id),
      destinationName: String(row.destination_name),
      poiType: String(row.poi_type),
      name: String(row.name),
      address: (row.address as string | null) ?? null,
      openHours: (row.open_hours as string | null) ?? null,
      suggestedMinutes: row.suggested_minutes === null ? null : Number(row.suggested_minutes),
      avgCost: Number(row.avg_cost ?? 0).toFixed(2),
      status: String(row.status),
      coverUrl: (row.cover_url as string | null) ?? null,
      extra: (row.extra as Record<string, unknown>) ?? {},
      tags: (row.tags as string[]) ?? [],
      calibratedFields: sources.filter((item) => item.manualValue !== null).map((item) => item.field),
      openIssues: issues.filter((item) => item.status === 'open').length,
      lastSyncedAt: row.last_synced_at ? (row.last_synced_at as Date).toISOString() : null,
      intro: ((row.intro as string | null) ?? '').trim() || null,
      introDraft: ((row.intro_draft as string | null) ?? '').trim() || null,
      introStatus: String(row.intro_status ?? 'none') as AdminPoiRow['introStatus'],
      sources,
      links,
      issues,
    };
  }

  async listFieldSources(poiId: number): Promise<PoiFieldSourceItem[]> {
    const { rows } = await this.db.query(
      `select field_name, source_value, manual_value, calibrated_by, calibrated_at
         from poi_field_source where poi_id = $1 order by field_name`,
      [poiId],
    );
    return (rows as Array<{
      field_name: string;
      source_value: string | null;
      manual_value: string | null;
      calibrated_by: number | null;
      calibrated_at: Date | null;
    }>).map((row) => ({
      field: row.field_name,
      sourceValue: row.source_value,
      manualValue: row.manual_value,
      calibratedBy: row.calibrated_by === null ? null : Number(row.calibrated_by),
      calibratedAt: row.calibrated_at ? row.calibrated_at.toISOString() : null,
    }));
  }

  async listLinks(poiId: number) {
    const { rows } = await this.db.query(
      `select id, platform, url, link_type, status from external_link where poi_id = $1 order by id`,
      [poiId],
    );
    return (rows as Array<{ id: number; platform: string; url: string; link_type: string; status: string }>).map(
      (row) => ({
        id: Number(row.id),
        platform: row.platform,
        url: row.url,
        linkType: row.link_type,
        status: row.status,
      }),
    );
  }

  async listIssuesOfPoi(poiId: number) {
    const { rows } = await this.db.query(
      `select id, issue_type, detail, status, detected_at from content_issue
        where poi_id = $1 order by detected_at desc`,
      [poiId],
    );
    return (rows as Array<{
      id: number;
      issue_type: string;
      detail: string | null;
      status: string;
      detected_at: Date;
    }>).map((row) => ({
      id: Number(row.id),
      issueType: row.issue_type,
      detail: row.detail,
      status: row.status,
      detectedAt: row.detected_at.toISOString(),
    }));
  }

  async createPoi(input: {
    destinationId: number;
    poiType: string;
    name: string;
    address?: string;
    openHours?: string;
    suggestedMinutes?: number;
    avgCost?: string;
    /** 来源：manual 手工录入 / import 批量导入 / vendor 三方同步 */
    source?: string;
  }): Promise<number> {
    const { rows } = await this.db.query(
      `insert into poi (destination_id, poi_type, name, address, open_hours, suggested_minutes,
                        avg_cost, status, source)
       values ($1, $2, $3, $4, $5, $6, $7, 'visible', $8)
       returning id`,
      [
        input.destinationId,
        input.poiType,
        input.name,
        input.address ?? null,
        input.openHours ?? null,
        input.suggestedMinutes ?? null,
        input.avgCost ?? '0',
        input.source ?? 'manual',
      ],
    );
    return Number((rows[0] as { id: number }).id);
  }

  async updatePoi(
    id: number,
    patch: {
      name?: string;
      address?: string | null;
      openHours?: string | null;
      suggestedMinutes?: number | null;
      avgCost?: string;
      coverUrl?: string | null;
      destinationId?: number;
      poiType?: string;
      lat?: number | null;
      lng?: number | null;
    },
  ): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update poi
          set name = coalesce($2, name),
              address = case when $3::boolean then $4 else address end,
              open_hours = case when $5::boolean then $6 else open_hours end,
              suggested_minutes = case when $7::boolean then $8 else suggested_minutes end,
              avg_cost = coalesce($9::numeric, avg_cost),
              cover_url = case when $10::boolean then $11 else cover_url end,
              destination_id = coalesce($12, destination_id),
              poi_type = coalesce($13, poi_type),
              lat = case when $14::boolean then $15 else lat end,
              lng = case when $16::boolean then $17 else lng end,
              updated_at = now()
        where id = $1`,
      [
        id,
        patch.name ?? null,
        patch.address !== undefined,
        patch.address ?? null,
        patch.openHours !== undefined,
        patch.openHours ?? null,
        patch.suggestedMinutes !== undefined,
        patch.suggestedMinutes ?? null,
        patch.avgCost ?? null,
        patch.coverUrl !== undefined,
        patch.coverUrl ?? null,
        patch.destinationId ?? null,
        patch.poiType ?? null,
        patch.lat !== undefined,
        patch.lat ?? null,
        patch.lng !== undefined,
        patch.lng ?? null,
      ],
    );
    return (rowCount ?? 0) > 0;
  }

  async setPoiStatus(poiId: number, status: 'visible' | 'offline'): Promise<void> {
    await this.db.query(`update poi set status = $2, updated_at = now() where id = $1`, [poiId, status]);
  }

  async replaceTags(poiId: number, tagIds: number[]): Promise<void> {
    await this.db.withTransaction(async (client) => {
      await client.query(`delete from poi_tag where poi_id = $1`, [poiId]);
      for (const tagId of tagIds) {
        await client.query(`insert into poi_tag (poi_id, tag_id) values ($1, $2)`, [poiId, tagId]);
      }
    });
  }

  /* --------------------------- 字段校准（BR-05） --------------------------- */

  async upsertFieldSource(input: {
    poiId: number;
    field: string;
    sourceValue: string | null;
    manualValue: string | null;
    calibratedBy: number | null;
  }): Promise<void> {
    await this.db.query(
      `insert into poi_field_source (poi_id, field_name, source_value, manual_value, calibrated_by, calibrated_at, updated_at)
       values ($1, $2, $3, $4, $5, case when $4::text is null then null else now() end, now())
       on conflict (poi_id, field_name)
       do update set source_value = coalesce(poi_field_source.source_value, excluded.source_value),
                     manual_value = excluded.manual_value,
                     calibrated_by = excluded.calibrated_by,
                     calibrated_at = case when excluded.manual_value is null then null else now() end,
                     updated_at = now()`,
      [input.poiId, input.field, input.sourceValue, input.manualValue, input.calibratedBy],
    );
  }

  async findFieldSource(poiId: number, field: string): Promise<PoiFieldSourceItem | null> {
    const { rows } = await this.db.query(
      `select field_name, source_value, manual_value, calibrated_by, calibrated_at
         from poi_field_source where poi_id = $1 and field_name = $2`,
      [poiId, field],
    );
    if (rows.length === 0) return null;
    const row = rows[0] as {
      field_name: string;
      source_value: string | null;
      manual_value: string | null;
      calibrated_by: number | null;
      calibrated_at: Date | null;
    };
    return {
      field: row.field_name,
      sourceValue: row.source_value,
      manualValue: row.manual_value,
      calibratedBy: row.calibrated_by === null ? null : Number(row.calibrated_by),
      calibratedAt: row.calibrated_at ? row.calibrated_at.toISOString() : null,
    };
  }

  async currentFieldValue(poiId: number, column: string): Promise<string | null> {
    const { rows } = await this.db.query(`select ${column} as value from poi where id = $1`, [poiId]);
    if (rows.length === 0) return null;
    const value = (rows[0] as { value: unknown }).value;
    return value === null || value === undefined ? null : String(value);
  }

  async setFieldValue(poiId: number, column: string, value: string | null): Promise<void> {
    await this.db.query(
      `update poi set ${column} = $2, updated_at = now() where id = $1`,
      [poiId, value],
    );
  }

  /* ------------------------------- 问题清单 ------------------------------- */

  async listIssues(status?: string): Promise<AdminIssueRow[]> {
    const { rows } = await this.db.query(
      `select ci.id, ci.poi_id, p.name as poi_name, ci.issue_type, ci.detail, ci.status, ci.detected_at
         from content_issue ci
         join poi p on p.id = ci.poi_id
        where ($1::text is null or ci.status = $1)
        order by ci.detected_at desc, ci.id desc
        limit 100`,
      [status ?? null],
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      poiId: Number(row.poi_id),
      poiName: String(row.poi_name),
      issueType: String(row.issue_type),
      detail: (row.detail as string | null) ?? null,
      status: String(row.status),
      detectedAt: (row.detected_at as Date).toISOString(),
    }));
  }

  async handleIssue(id: number, action: 'resolve' | 'ignore', adminId: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update content_issue
          set status = $2, resolved_by = $3, resolved_at = now()
        where id = $1 and status = 'open'`,
      [id, action === 'resolve' ? 'resolved' : 'ignored', adminId],
    );
    return (rowCount ?? 0) > 0;
  }

  /* -------------------------------- 同步 -------------------------------- */

  async startSyncBatch(vendor: string, total: number): Promise<number> {
    const { rows } = await this.db.query(
      `insert into sync_batch (vendor, started_at, total_count, status)
       values ($1, now(), $2, 'running') returning id`,
      [vendor, total],
    );
    return Number((rows[0] as { id: number }).id);
  }

  async finishSyncBatch(
    id: number,
    counts: { updated: number; skipped: number; failed: number },
  ): Promise<void> {
    await this.db.query(
      `update sync_batch
          set finished_at = now(), updated_count = $2, skipped_count = $3, failed_count = $4,
              status = case when $4 > 0 then 'partial' else 'success' end
        where id = $1`,
      [id, counts.updated, counts.skipped, counts.failed],
    );
  }

  async listSyncBatches(limit = 10): Promise<SyncBatchRow[]> {
    const { rows } = await this.db.query(
      `select id, vendor, started_at, finished_at, total_count, updated_count, skipped_count,
              failed_count, status
         from sync_batch order by started_at desc limit $1`,
      [limit],
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      vendor: String(row.vendor),
      startedAt: (row.started_at as Date).toISOString(),
      finishedAt: row.finished_at ? (row.finished_at as Date).toISOString() : null,
      totalCount: Number(row.total_count),
      updatedCount: Number(row.updated_count),
      skippedCount: Number(row.skipped_count),
      failedCount: Number(row.failed_count),
      status: String(row.status),
    }));
  }

  /** 同步候选：只更新未被人工校准过的字段 */
  async listSyncCandidates(limit: number) {
    const { rows } = await this.db.query(
      `select p.id, p.name, p.open_hours,
              coalesce((select array_agg(fs.field_name) from poi_field_source fs
                         where fs.poi_id = p.id and fs.manual_value is not null), '{}') as locked_fields
         from poi p
        where p.status = 'visible'
        order by p.id asc limit $1`,
      [limit],
    );
    return rows as Array<{ id: number; name: string; open_hours: string | null; locked_fields: string[] }>;
  }
}
