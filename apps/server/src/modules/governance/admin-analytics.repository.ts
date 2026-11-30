import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type { AdminUserRow, AuditLogRow, DashboardMetrics } from '@zhilv/contracts';

/**
 * 看板与治理数据查询。
 * 指标直接从业务表聚合（不依赖预计算），保证后台看到的数与 C 端一致。
 */
@Injectable()
export class AdminAnalyticsRepository {
  constructor(private readonly db: DbService) {}

  async listUsers(params: {
    keyword?: string;
    status?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: Array<Omit<AdminUserRow, 'phoneMasked'> & { phoneCipher: string | null }>; total: number }> {
    const offset = (params.page - 1) * params.pageSize;
    const where = `where ($1::text is null or u.nickname ilike '%' || $1 || '%')
                     and ($2::text is null or u.status = $2)`;

    const { rows } = await this.db.query(
      `select u.id, u.nickname, u.phone_cipher, u.status, u.created_at, u.last_login_at,
              (select count(*) from trip t where t.owner_id = u.id and t.status <> 'deleted')::int as trip_count
         from app_user u
         ${where}
        order by u.id desc
        limit $3 offset $4`,
      [params.keyword ?? null, params.status ?? null, params.pageSize, offset],
    );

    const { rows: countRows } = await this.db.query(
      `select count(*)::int as total from app_user u ${where}`,
      [params.keyword ?? null, params.status ?? null],
    );

    const items = (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      nickname: String(row.nickname),
      phoneCipher: (row.phone_cipher as string | null) ?? null,
      status: String(row.status),
      createdAt: (row.created_at as Date).toISOString(),
      tripCount: Number(row.trip_count ?? 0),
      lastActiveAt: row.last_login_at ? (row.last_login_at as Date).toISOString() : null,
    }));

    return { items, total: Number((countRows[0] as { total: number }).total ?? 0) };
  }

  async setUserStatus(userId: number, status: 'active' | 'disabled'): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update app_user set status = $2, updated_at = now() where id = $1`,
      [userId, status],
    );
    return (rowCount ?? 0) > 0;
  }

  async listAuditLogs(params: {
    actorType?: string;
    action?: string;
    result?: string;
    from?: string;
    to?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: AuditLogRow[]; total: number }> {
    const offset = (params.page - 1) * params.pageSize;
    const where = `where ($1::text is null or a.actor_type = $1)
                     and ($2::text is null or a.action = $2)
                     and ($3::text is null or a.result = $3)
                     and ($4::timestamptz is null or a.created_at >= $4)
                     and ($5::timestamptz is null or a.created_at <= $5)`;

    const { rows } = await this.db.query(
      `select a.id, a.actor_id, a.actor_type, a.action, a.target_type, a.target_id, a.result,
              a.detail, a.created_at,
              case when a.actor_type = 'admin' then au.username else u.nickname end as actor_name
         from audit_log a
         left join admin_user au on a.actor_type = 'admin' and au.id = a.actor_id
         left join app_user u on a.actor_type = 'user' and u.id = a.actor_id
         ${where}
        order by a.created_at desc, a.id desc
        limit $6 offset $7`,
      [
        params.actorType ?? null,
        params.action ?? null,
        params.result ?? null,
        params.from ?? null,
        params.to ?? null,
        params.pageSize,
        offset,
      ],
    );

    const { rows: countRows } = await this.db.query(
      `select count(*)::int as total from audit_log a ${where}`,
      [params.actorType ?? null, params.action ?? null, params.result ?? null, params.from ?? null, params.to ?? null],
    );

    const items = (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      actorId: row.actor_id === null ? null : Number(row.actor_id),
      actorType: String(row.actor_type),
      actorName: (row.actor_name as string | null) ?? null,
      action: String(row.action),
      targetType: (row.target_type as string | null) ?? null,
      targetId: row.target_id === null ? null : Number(row.target_id),
      result: String(row.result),
      detail: (row.detail as Record<string, unknown>) ?? {},
      createdAt: (row.created_at as Date).toISOString(),
    }));

    return { items, total: Number((countRows[0] as { total: number }).total ?? 0) };
  }

  async metrics(days: number): Promise<DashboardMetrics> {
    const [overview, funnel, sources, trend, content] = await Promise.all([
      this.overview(),
      this.funnel(),
      this.sourceDistribution(),
      this.trend(days),
      this.contentHealth(),
    ]);
    return { overview, funnel, sources, trend, content };
  }

  private async overview() {
    const { rows } = await this.db.query(
      `select
         (select count(*) from app_user)::int as users,
         (select count(*) from trip where status <> 'deleted')::int as trips,
         (select count(*) from poi where status = 'visible')::int as pois,
         (select count(*) from content_issue where status = 'open')::int as open_issues`,
    );
    const row = rows[0] as { users: number; trips: number; pois: number; open_issues: number };
    return {
      users: Number(row.users),
      trips: Number(row.trips),
      pois: Number(row.pois),
      openIssues: Number(row.open_issues),
    };
  }

  /** 生成→保存：保存按 status 判断 */
  private async funnel() {
    const { rows } = await this.db.query(
      `select
         (select count(*) from trip where status <> 'deleted')::int as generated,
         (select count(*) from trip where status in ('confirmed', 'archived'))::int as saved`,
    );
    const row = rows[0] as { generated: number; saved: number };
    const generated = Number(row.generated);
    const saved = Number(row.saved);
    return {
      generated,
      saved,
      saveRate: generated === 0 ? 0 : Math.round((saved / generated) * 1000) / 10,
    };
  }

  private async sourceDistribution() {
    const { rows } = await this.db.query(
      `select input_source as source, count(*)::int as count
         from trip where status <> 'deleted'
        group by input_source order by count desc`,
    );
    return (rows as Array<{ source: string; count: number }>).map((row) => ({
      source: row.source,
      count: Number(row.count),
    }));
  }

  private async trend(days: number) {
    const safeDays = Math.min(30, Math.max(1, days));
    const { rows } = await this.db.query(
      `with span as (
         select generate_series(current_date - ($1::int - 1), current_date, interval '1 day')::date as day
       )
       select to_char(span.day, 'YYYY-MM-DD') as date,
              (select count(*) from trip t
                where t.status <> 'deleted' and t.created_at::date = span.day)::int as generated,
              (select count(*) from trip t
                where t.status in ('confirmed', 'archived') and t.created_at::date = span.day)::int as saved
         from span order by span.day`,
      [safeDays],
    );
    return (rows as Array<{ date: string; generated: number; saved: number }>).map((row) => ({
      date: row.date,
      generated: Number(row.generated),
      saved: Number(row.saved),
    }));
  }

  private async contentHealth() {
    const { rows } = await this.db.query(
      `select
         (select count(*) from poi)::int as total,
         (select count(*) from poi where status = 'visible')::int as visible,
         (select count(*) from poi where cover_url is null)::int as missing_cover,
         (select count(*) from poi where open_hours is null)::int as missing_open_hours,
         (select count(*) from poi_field_source where manual_value is not null)::int as calibrated,
         (select count(*) from content_issue where status = 'open')::int as open_issues`,
    );
    const row = rows[0] as Record<string, number>;

    const { rows: syncRows } = await this.db.query(
      `select started_at, status from sync_batch order by started_at desc limit 1`,
    );
    const lastSync = syncRows[0] as { started_at: Date; status: string } | undefined;

    return {
      total: Number(row.total),
      visible: Number(row.visible),
      missingCover: Number(row.missing_cover),
      missingOpenHours: Number(row.missing_open_hours),
      calibratedFields: Number(row.calibrated),
      openIssues: Number(row.open_issues),
      lastSyncAt: lastSync ? lastSync.started_at.toISOString() : null,
      lastSyncStatus: lastSync ? lastSync.status : null,
    };
  }
}
