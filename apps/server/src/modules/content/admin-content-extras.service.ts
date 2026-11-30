import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AdminLinkRow,
  AdminTipDetail,
  AdminTipRow,
  CreateLinkInput,
  CreateTipInput,
  LinkCheckResult,
  LinkStats,
  TipTargetInput,
  TipTriggerInput,
  UpdateLinkInput,
  UpdateTipInput,
} from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';
import { AuditService } from '../../shared/audit/audit.module';

/**
 * M16 贴士素材 + M17 外链管理。
 * 两者都挂在内容域下，与 POI 的关联简单，不必再拆模块。
 */
@Injectable()
export class AdminContentExtrasService {
  private readonly logger = new Logger(AdminContentExtrasService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /* --------------------------------- 贴士 --------------------------------- */

  async listTips(status?: string): Promise<AdminTipRow[]> {
    const { rows } = await this.db.query(
      `select t.id, t.title, t.content, t.image_url, t.status, t.updated_at,
              (select count(*) from tip_target x where x.tip_id = t.id)::int as target_count,
              (select count(*) from tip_trigger x where x.tip_id = t.id)::int as trigger_count
         from tip t
        where ($1::text is null or t.status = $1)
        order by t.id desc limit 100`,
      [status ?? null],
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      title: String(row.title),
      content: String(row.content),
      imageUrl: (row.image_url as string | null) ?? null,
      status: String(row.status),
      targetCount: Number(row.target_count ?? 0),
      triggerCount: Number(row.trigger_count ?? 0),
      updatedAt: (row.updated_at as Date).toISOString(),
    }));
  }

  async getTip(id: number): Promise<AdminTipDetail> {
    const { rows } = await this.db.query(
      `select id, title, content, image_url, status, updated_at from tip where id = $1`,
      [id],
    );
    if (rows.length === 0) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '贴士不存在' });
    }
    const row = rows[0] as Record<string, unknown>;

    const targets = await this.listTipTargets(id);
    const triggers = await this.listTipTriggers(id);

    return {
      id: Number(row.id),
      title: String(row.title),
      content: String(row.content),
      imageUrl: (row.image_url as string | null) ?? null,
      status: String(row.status),
      targetCount: targets.length,
      triggerCount: triggers.length,
      updatedAt: (row.updated_at as Date).toISOString(),
      targets,
      triggers,
    };
  }

  private async listTipTargets(tipId: number) {
    const { rows } = await this.db.query(
      `select tt.target_type, tt.target_id,
              case when tt.target_type = 'destination' then d.name else p.name end as target_name
         from tip_target tt
         left join destination d on tt.target_type = 'destination' and d.id = tt.target_id
         left join poi p on tt.target_type = 'poi' and p.id = tt.target_id
        where tt.tip_id = $1
        order by tt.target_type, tt.target_id`,
      [tipId],
    );
    return (rows as Array<{ target_type: string; target_id: number; target_name: string | null }>).map(
      (row) => ({
        targetType: row.target_type,
        targetId: Number(row.target_id),
        targetName: row.target_name ?? '(已删除)',
      }),
    );
  }

  private async listTipTriggers(tipId: number) {
    const { rows } = await this.db.query(
      `select tr.crowd_tag_id, tg.name as crowd_tag_name, tr.time_slot, tr.poi_type, tr.priority
         from tip_trigger tr
         left join tag tg on tg.id = tr.crowd_tag_id
        where tr.tip_id = $1
        order by tr.priority desc, tr.id`,
      [tipId],
    );
    return (rows as Array<{
      crowd_tag_id: number | null;
      crowd_tag_name: string | null;
      time_slot: string;
      poi_type: string | null;
      priority: number;
    }>).map((row) => ({
      crowdTagId: row.crowd_tag_id === null ? null : Number(row.crowd_tag_id),
      crowdTagName: row.crowd_tag_name,
      timeSlot: row.time_slot,
      poiType: row.poi_type,
      priority: Number(row.priority),
    }));
  }

  async createTip(input: CreateTipInput, adminId: number): Promise<{ id: number }> {
    const id = await this.db.withTransaction(async (client) => {
      const { rows } = await client.query(
        `insert into tip (title, content, image_url, status) values ($1, $2, $3, $4) returning id`,
        [input.title, input.content, input.imageUrl ?? null, input.status ?? 'online'],
      );
      const tipId = Number((rows[0] as { id: number }).id);
      await this.replaceTargetsWith(client, tipId, input.targets ?? []);
      await this.replaceTriggersWith(client, tipId, input.triggers ?? []);
      return tipId;
    });

    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tip.create',
      targetType: 'tip',
      targetId: id,
      detail: { title: input.title },
    });
    return { id };
  }

  async updateTip(id: number, patch: UpdateTipInput, adminId: number): Promise<{ ok: boolean }> {
    const { rowCount } = await this.db.query(
      `update tip
          set title = coalesce($2, title),
              content = coalesce($3, content),
              image_url = case when $4::boolean then $5 else image_url end,
              status = coalesce($6, status),
              updated_at = now()
        where id = $1`,
      [id, patch.title ?? null, patch.content ?? null, patch.imageUrl !== undefined, patch.imageUrl ?? null, patch.status ?? null],
    );
    if (!rowCount) throw new NotFoundException({ code: ErrorCode.NotFound, message: '贴士不存在' });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tip.update',
      targetType: 'tip',
      targetId: id,
      detail: patch,
    });
    return { ok: true };
  }

  async setTipTargets(tipId: number, targets: TipTargetInput[], adminId: number): Promise<{ ok: boolean }> {
    await this.getTip(tipId);
    await this.db.withTransaction(async (client) => {
      await this.replaceTargetsWith(client, tipId, targets);
    });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tip.targets',
      targetType: 'tip',
      targetId: tipId,
      detail: { count: targets.length },
    });
    return { ok: true };
  }

  async setTipTriggers(
    tipId: number,
    triggers: TipTriggerInput[],
    adminId: number,
  ): Promise<{ ok: boolean }> {
    await this.getTip(tipId);
    await this.db.withTransaction(async (client) => {
      await this.replaceTriggersWith(client, tipId, triggers);
    });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tip.triggers',
      targetType: 'tip',
      targetId: tipId,
      detail: { count: triggers.length },
    });
    return { ok: true };
  }

  private async replaceTargetsWith(
    client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    tipId: number,
    targets: TipTargetInput[],
  ): Promise<void> {
    await client.query(`delete from tip_target where tip_id = $1`, [tipId]);
    for (const target of targets) {
      await client.query(
        `insert into tip_target (tip_id, target_type, target_id) values ($1, $2, $3)
         on conflict do nothing`,
        [tipId, target.targetType, target.targetId],
      );
    }
  }

  private async replaceTriggersWith(
    client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    tipId: number,
    triggers: TipTriggerInput[],
  ): Promise<void> {
    await client.query(`delete from tip_trigger where tip_id = $1`, [tipId]);
    for (const trigger of triggers) {
      await client.query(
        `insert into tip_trigger (tip_id, crowd_tag_id, time_slot, poi_type, priority)
         values ($1, $2, $3, $4, $5)`,
        [
          tipId,
          trigger.crowdTagId ?? null,
          trigger.timeSlot ?? 'any',
          trigger.poiType ?? null,
          trigger.priority ?? 0,
        ],
      );
    }
  }

  /* --------------------------------- 外链 --------------------------------- */

  async listLinks(params: { status?: string; poiId?: number }): Promise<AdminLinkRow[]> {
    const { rows } = await this.db.query(
      `select l.id, l.poi_id, p.name as poi_name, l.platform, l.url, l.link_type, l.status,
              l.last_checked_at
         from external_link l
         join poi p on p.id = l.poi_id
        where ($1::text is null or l.status = $1)
          and ($2::bigint is null or l.poi_id = $2)
        order by l.id desc limit 200`,
      [params.status ?? null, params.poiId ?? null],
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      poiId: Number(row.poi_id),
      poiName: String(row.poi_name),
      platform: String(row.platform),
      url: String(row.url),
      linkType: String(row.link_type),
      status: String(row.status),
      lastCheckedAt: row.last_checked_at ? (row.last_checked_at as Date).toISOString() : null,
    }));
  }

  async createLink(input: CreateLinkInput, adminId: number): Promise<{ id: number }> {
    const { rows } = await this.db.query(
      `insert into external_link (poi_id, platform, url, link_type, status)
       values ($1, $2, $3, $4, 'unknown') returning id`,
      [input.poiId, input.platform, input.url, input.linkType ?? 'info'],
    );
    const id = Number((rows[0] as { id: number }).id);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'link.create',
      targetType: 'external_link',
      targetId: id,
      detail: { url: input.url },
    });
    return { id };
  }

  async updateLink(id: number, patch: UpdateLinkInput, adminId: number): Promise<{ ok: boolean }> {
    const { rowCount } = await this.db.query(
      `update external_link
          set platform = coalesce($2, platform),
              url = coalesce($3, url),
              link_type = coalesce($4, link_type),
              status = coalesce($5, status)
        where id = $1`,
      [id, patch.platform ?? null, patch.url ?? null, patch.linkType ?? null, patch.status ?? null],
    );
    if (!rowCount) throw new NotFoundException({ code: ErrorCode.NotFound, message: '外链不存在' });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'link.update',
      targetType: 'external_link',
      targetId: id,
      detail: patch,
    });
    return { ok: true };
  }

  async deleteLink(id: number, adminId: number): Promise<{ ok: boolean }> {
    const { rowCount } = await this.db.query(`delete from external_link where id = $1`, [id]);
    if (!rowCount) throw new NotFoundException({ code: ErrorCode.NotFound, message: '外链不存在' });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'link.delete',
      targetType: 'external_link',
      targetId: id,
    });
    return { ok: true };
  }

  async linkStats(): Promise<LinkStats> {
    const { rows } = await this.db.query(
      `select
         count(*)::int as total,
         count(*) filter (where status = 'valid')::int as valid,
         count(*) filter (where status = 'invalid')::int as invalid,
         count(*) filter (where status = 'unknown')::int as unknown
       from external_link`,
    );
    const row = rows[0] as { total: number; valid: number; invalid: number; unknown: number };
    return {
      total: Number(row.total),
      valid: Number(row.valid),
      invalid: Number(row.invalid),
      unknown: Number(row.unknown),
    };
  }

  /**
   * 批量检测：对 status=unknown 或超过 24 小时未检测的链接发 HEAD 请求。
   * 超时 3 秒、最多 20 条，避免后台请求被外部站点拖死。
   */
  async checkLinks(adminId: number): Promise<LinkCheckResult> {
    const { rows } = await this.db.query(
      `select id, url from external_link
        where status = 'unknown' or last_checked_at is null or last_checked_at < now() - interval '24 hours'
        order by id asc limit 20`,
    );
    const targets = rows as Array<{ id: number; url: string }>;
    if (targets.length === 0) return { checked: 0, valid: 0, invalid: 0 };

    let valid = 0;
    let invalid = 0;
    for (const target of targets) {
      const ok = await this.probe(target.url);
      if (ok) valid += 1;
      else invalid += 1;
      await this.db.query(
        `update external_link set status = $2, last_checked_at = now() where id = $1`,
        [target.id, ok ? 'valid' : 'invalid'],
      );
    }

    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'link.check',
      detail: { checked: targets.length, valid, invalid },
    });
    this.logger.log(`外链检测 ${targets.length} 条：有效 ${valid}，失效 ${invalid}`);
    return { checked: targets.length, valid, invalid };
  }

  private async probe(url: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(url, { method: 'HEAD', signal: controller.signal, redirect: 'follow' });
      return response.status < 400;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
