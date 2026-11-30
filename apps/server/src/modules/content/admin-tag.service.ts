import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AdminReasonRuleRow,
  AdminTagRow,
  CreateReasonRuleInput,
  CreateTagInput,
  ReasonCombo,
  UpdateReasonRuleInput,
  UpdateTagInput,
} from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';
import { AuditService } from '../../shared/audit/audit.module';

/**
 * M15 标签与推荐理由维护。
 * 标签改动会直接影响生成器的偏好打分与理由匹配，所以写操作全部记审计。
 */
@Injectable()
export class AdminTagService {
  private readonly logger = new Logger(AdminTagService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async listTags(): Promise<AdminTagRow[]> {
    const { rows } = await this.db.query(
      `select t.id, t.domain, t.name, t.sort_order, t.status,
              (select count(*) from poi_tag pt where pt.tag_id = t.id)::int as usage_count
         from tag t
        order by t.domain, t.sort_order, t.id`,
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      domain: String(row.domain) as AdminTagRow['domain'],
      name: String(row.name),
      sortOrder: Number(row.sort_order),
      status: String(row.status),
      usageCount: Number(row.usage_count ?? 0),
    }));
  }

  async createTag(input: CreateTagInput, adminId: number): Promise<{ id: number }> {
    const existing = await this.db.query(
      `select 1 from tag where domain = $1 and name = $2`,
      [input.domain, input.name],
    );
    if (existing.rows.length > 0) {
      throw new ConflictException({
        code: ErrorCode.Conflict,
        message: '该域下已存在同名标签',
      });
    }

    const { rows } = await this.db.query(
      `insert into tag (domain, name, sort_order, status) values ($1, $2, $3, 'active') returning id`,
      [input.domain, input.name, input.sortOrder ?? 100],
    );
    const id = Number((rows[0] as { id: number }).id);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tag.create',
      targetType: 'tag',
      targetId: id,
      detail: input,
    });
    return { id };
  }

  async updateTag(id: number, patch: UpdateTagInput, adminId: number): Promise<{ ok: boolean }> {
    // 必须在更新前读旧名字：更新后再读到的已是新值，改名同步会失效
    const { rows: before } = await this.db.query(`select domain, name from tag where id = $1`, [id]);
    if (before.length === 0) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '标签不存在' });
    }
    const oldTag = before[0] as { domain: string; name: string };

    const { rowCount } = await this.db.query(
      `update tag
          set name = coalesce($2, name),
              sort_order = coalesce($3, sort_order),
              status = coalesce($4, status)
        where id = $1`,
      [id, patch.name ?? null, patch.sortOrder ?? null, patch.status ?? null],
    );
    if (!rowCount) throw new NotFoundException({ code: ErrorCode.NotFound, message: '标签不存在' });

    // 改名要同步理由规则里的组合，否则规则会指向一个不存在的标签
    if (patch.name && patch.name !== oldTag.name) {
      await this.renameInRules(oldTag.domain, oldTag.name, patch.name, id, adminId);
    }

    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tag.update',
      targetType: 'tag',
      targetId: id,
      detail: patch,
    });
    return { ok: true };
  }

  /**
   * 删除标签：被内容引用时拒绝（避免内容标签突然消失），
   * 未引用则直接删除，并清理理由规则里残留的同名标签。
   */
  async deleteTag(id: number, adminId: number): Promise<{ ok: boolean }> {
    const { rows } = await this.db.query(
      `select t.domain, t.name,
              (select count(*) from poi_tag pt where pt.tag_id = t.id)::int as usage
         from tag t where t.id = $1`,
      [id],
    );
    if (rows.length === 0) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '标签不存在' });
    }
    const tag = rows[0] as { domain: string; name: string; usage: number };
    if (Number(tag.usage) > 0) {
      throw new ConflictException({
        code: ErrorCode.Conflict,
        message: `该标签已被 ${tag.usage} 个内容使用，先解除引用再删除`,
      });
    }

    await this.db.query(`delete from tag where id = $1`, [id]);
    await this.removeFromRules(tag.domain, tag.name, adminId);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tag.delete',
      targetType: 'tag',
      targetId: id,
      detail: tag,
    });
    return { ok: true };
  }

  /* ------------------------------ 理由规则 ------------------------------ */

  async listReasonRules(): Promise<AdminReasonRuleRow[]> {
    const { rows } = await this.db.query(
      `select id, combo, reason_text, priority, status
         from reason_rule order by priority desc, id asc`,
    );
    return (rows as Array<{
      id: number;
      combo: ReasonCombo;
      reason_text: string;
      priority: number;
      status: string;
    }>).map((row) => ({
      id: Number(row.id),
      combo: row.combo ?? {},
      reasonText: row.reason_text,
      priority: Number(row.priority),
      status: row.status,
    }));
  }

  async createReasonRule(
    input: CreateReasonRuleInput,
    adminId: number,
  ): Promise<{ id: number }> {
    await this.assertTagsExist(input.combo);

    const { rows } = await this.db.query(
      `insert into reason_rule (combo, reason_text, priority, status)
       values ($1::jsonb, $2, $3, $4) returning id`,
      [JSON.stringify(input.combo), input.reasonText, input.priority ?? 0, input.status ?? 'active'],
    );
    const id = Number((rows[0] as { id: number }).id);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'reason.create',
      targetType: 'reason_rule',
      targetId: id,
      detail: { combo: input.combo, reasonText: input.reasonText },
    });
    return { id };
  }

  async updateReasonRule(
    id: number,
    patch: UpdateReasonRuleInput,
    adminId: number,
  ): Promise<{ ok: boolean }> {
    if (patch.combo) await this.assertTagsExist(patch.combo);

    const { rowCount } = await this.db.query(
      `update reason_rule
          set combo = coalesce($2::jsonb, combo),
              reason_text = coalesce($3, reason_text),
              priority = coalesce($4, priority),
              status = coalesce($5, status)
        where id = $1`,
      [
        id,
        patch.combo ? JSON.stringify(patch.combo) : null,
        patch.reasonText ?? null,
        patch.priority ?? null,
        patch.status ?? null,
      ],
    );
    if (!rowCount) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '推荐理由不存在' });
    }
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'reason.update',
      targetType: 'reason_rule',
      targetId: id,
      detail: patch,
    });
    return { ok: true };
  }

  async deleteReasonRule(id: number, adminId: number): Promise<{ ok: boolean }> {
    const { rowCount } = await this.db.query(`delete from reason_rule where id = $1`, [id]);
    if (!rowCount) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '推荐理由不存在' });
    }
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'reason.delete',
      targetType: 'reason_rule',
      targetId: id,
    });
    return { ok: true };
  }

  /* -------------------------------- 内部 -------------------------------- */

  private async assertTagsExist(combo: ReasonCombo): Promise<void> {
    for (const [domain, names] of Object.entries(combo)) {
      if (!names || names.length === 0) continue;
      const { rows } = await this.db.query(
        `select name from tag where domain = $1 and name = any($2::text[])`,
        [domain, names],
      );
      const found = new Set((rows as Array<{ name: string }>).map((row) => row.name));
      const missing = names.filter((name) => !found.has(name));
      if (missing.length > 0) {
        throw new BadRequestException({
          code: ErrorCode.ValidationFailed,
          message: `${domain} 域下不存在标签：${missing.join('、')}`,
        });
      }
    }
  }

  /** 标签改名后，把理由规则 combo 里的旧名字替换成新名字 */
  private async renameInRules(
    domain: string,
    oldName: string,
    newName: string,
    tagId: number,
    adminId: number,
  ): Promise<void> {
    const { rows: rules } = await this.db.query(`select id, combo from reason_rule`);
    for (const rule of rules as Array<{ id: number; combo: ReasonCombo }>) {
      const names = rule.combo?.[domain as keyof ReasonCombo];
      if (!names || !names.includes(oldName)) continue;
      const next = { ...rule.combo, [domain]: names.map((n) => (n === oldName ? newName : n)) };
      await this.db.query(`update reason_rule set combo = $2::jsonb where id = $1`, [
        rule.id,
        JSON.stringify(next),
      ]);
      this.logger.log(`标签改名同步规则 rule=${rule.id} ${domain}: ${oldName} -> ${newName}`);
    }

    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tag.rename.cascade',
      targetType: 'tag',
      targetId: tagId,
      detail: { domain, from: oldName, to: newName },
    });
  }

  /** 删除标签后清理理由规则里的残留组合 */
  private async removeFromRules(domain: string, name: string, adminId: number): Promise<void> {
    const { rows: rules } = await this.db.query(`select id, combo from reason_rule`);
    for (const rule of rules as Array<{ id: number; combo: ReasonCombo }>) {
      const names = rule.combo?.[domain as keyof ReasonCombo];
      if (!names || !names.includes(name)) continue;
      const next = { ...rule.combo, [domain]: names.filter((n) => n !== name) };
      const empty = Object.values(next).every((list) => !list || list.length === 0);
      if (empty) {
        // 组合被清空后规则永远不会命中，直接删掉
        await this.db.query(`delete from reason_rule where id = $1`, [rule.id]);
      } else {
        await this.db.query(`update reason_rule set combo = $2::jsonb where id = $1`, [
          rule.id,
          JSON.stringify(next),
        ]);
      }
    }
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'tag.delete.cascade',
      targetType: 'tag',
      detail: { domain, name },
    });
  }
}
