import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AdminDestinationRow,
  AdminIntroFilter,
  AdminIssueRow,
  AdminPoiDetail,
  AdminPoiRow,
  CreateDestinationInput,
  CreatePoiInput,
  SyncBatchRow,
  UpdateDestinationInput,
  UpdatePoiInput,
} from '@zhilv/contracts';
import { AdminContentRepository, CALIBRATABLE_FIELDS } from './admin-content.repository';
import { AuditService } from '../../shared/audit/audit.module';

/** M14 内容库：目的地上架、内容维护、字段校准（BR-05）、上下架、待校准清单、三方同步 */
@Injectable()
export class AdminContentService {
  private readonly logger = new Logger(AdminContentService.name);

  constructor(
    private readonly repo: AdminContentRepository,
    private readonly audit: AuditService,
  ) {}

  listDestinations(): Promise<AdminDestinationRow[]> {
    return this.repo.listDestinations();
  }

  async createDestination(input: CreateDestinationInput, adminId: number): Promise<{ id: number }> {
    const id = await this.repo.createDestination(input);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'destination.create',
      targetType: 'destination',
      targetId: id,
      detail: input,
    });
    return { id };
  }

  async updateDestination(
    id: number,
    patch: UpdateDestinationInput,
    adminId: number,
  ): Promise<{ ok: boolean }> {
    const ok = await this.repo.updateDestination(id, patch);
    if (!ok) throw new NotFoundException({ code: ErrorCode.NotFound, message: '城市不存在' });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'destination.update',
      targetType: 'destination',
      targetId: id,
      detail: patch,
    });
    return { ok };
  }

  listPois(params: {
    destinationId?: number;
    poiType?: string;
    status?: string;
    introStatus?: AdminIntroFilter;
    keyword?: string;
    page: number;
    pageSize: number;
  }): Promise<{ items: AdminPoiRow[]; total: number }> {
    return this.repo.listPois(params);
  }

  async getPoi(poiId: number): Promise<AdminPoiDetail> {
    const detail = await this.repo.findPoiDetail(poiId);
    if (!detail) throw new NotFoundException({ code: ErrorCode.NotFound, message: '内容不存在' });
    return detail;
  }

  async createPoi(input: CreatePoiInput, adminId: number): Promise<{ id: number }> {
    const id = await this.repo.createPoi(input);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'poi.create',
      targetType: 'poi',
      targetId: id,
      detail: input,
    });
    return { id };
  }

  async updatePoi(poiId: number, patch: UpdatePoiInput, adminId: number): Promise<{ ok: boolean }> {
    const ok = await this.repo.updatePoi(poiId, patch);
    if (!ok) throw new NotFoundException({ code: ErrorCode.NotFound, message: '内容不存在' });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'poi.update',
      targetType: 'poi',
      targetId: poiId,
      detail: patch,
    });
    return { ok };
  }

  /**
   * 字段级校准（BR-05）：写 manual_value 并同步到 poi 当前值；此后同步任务跳过该字段。
   * 传 null 表示撤销校准，回退到 source_value（第三方值）。
   */
  async calibrateField(
    poiId: number,
    field: string,
    manualValue: string | number | null,
    adminId: number,
    note?: string,
  ): Promise<{ field: string; sourceValue: string | null; manualValue: string | null }> {
    const column = CALIBRATABLE_FIELDS[field];
    if (!column) {
      throw new ConflictException({
        code: ErrorCode.FieldNotCalibratable,
        message: `字段 ${field} 不支持人工校准`,
      });
    }

    const detail = await this.getPoi(poiId);
    const existing = await this.repo.findFieldSource(poiId, field);
    const currentValue = await this.repo.currentFieldValue(poiId, column);

    // 第一次校准时，把当前值记为第三方来源值（已有则保留最早的那个）
    const sourceValue = existing?.sourceValue ?? currentValue;
    const nextManual = manualValue === null ? null : String(manualValue);

    await this.repo.upsertFieldSource({
      poiId,
      field,
      sourceValue,
      manualValue: nextManual,
      calibratedBy: nextManual === null ? null : adminId,
    });
    await this.repo.setFieldValue(poiId, column, nextManual ?? sourceValue);

    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: nextManual === null ? 'poi.calibrate.undo' : 'poi.calibrate',
      targetType: 'poi',
      targetId: poiId,
      detail: { field, before: currentValue, after: nextManual ?? sourceValue, note },
    });

    this.logger.log(`字段校准 poi=${poiId} ${field} -> ${nextManual ?? '(撤销)'}`);
    return { field, sourceValue, manualValue: nextManual };
  }

  async setPoiStatus(poiId: number, status: 'visible' | 'offline', adminId: number): Promise<void> {
    await this.getPoi(poiId);
    await this.repo.setPoiStatus(poiId, status);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: status === 'offline' ? 'poi.offline' : 'poi.online',
      targetType: 'poi',
      targetId: poiId,
    });
  }

  async replaceTags(poiId: number, tagIds: number[], adminId: number): Promise<{ ok: boolean }> {
    await this.getPoi(poiId);
    await this.repo.replaceTags(poiId, tagIds);
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'poi.tags',
      targetType: 'poi',
      targetId: poiId,
      detail: { tagIds },
    });
    return { ok: true };
  }

  listIssues(status?: string): Promise<AdminIssueRow[]> {
    return this.repo.listIssues(status);
  }

  async handleIssue(id: number, action: 'resolve' | 'ignore', adminId: number): Promise<{ ok: boolean }> {
    const ok = await this.repo.handleIssue(id, action, adminId);
    if (!ok) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '待处理项不存在或已处理' });
    }
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: `issue.${action}`,
      targetType: 'content_issue',
      targetId: id,
    });
    return { ok: true };
  }

  listSyncBatches(): Promise<SyncBatchRow[]> {
    return this.repo.listSyncBatches(10);
  }

  /**
   * 三方同步（模拟实现）。
   * 当前没有接入真实供应商：这里模拟一次批次，只更新未被人工校准的字段，
   * 并把结果写进 sync_batch 供供给健康度统计。接入真实 API 时替换此方法即可。
   */
  async runSync(adminId: number): Promise<{ batchId: number; updated: number; skipped: number }> {
    const candidates = await this.repo.listSyncCandidates(200);
    const batchId = await this.repo.startSyncBatch('mock-vendor', candidates.length);

    let updated = 0;
    let skipped = 0;
    for (const item of candidates) {
      if ((item.locked_fields ?? []).length > 0) {
        skipped += 1;
        continue;
      }
      // 模拟：把开放时间补成「全天」以外不变，仅记录同步时间
      await this.repo.updatePoi(item.id, {});
      updated += 1;
    }

    await this.repo.finishSyncBatch(batchId, { updated, skipped, failed: 0 });
    await this.audit.record({
      actorId: adminId,
      actorType: 'admin',
      action: 'content.sync',
      targetType: 'sync_batch',
      targetId: batchId,
      detail: { updated, skipped, total: candidates.length },
    });

    this.logger.log(`同步完成 batch=${batchId} 更新=${updated} 跳过=${skipped}`);
    return { batchId, updated, skipped };
  }
}
