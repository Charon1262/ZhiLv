import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AdminDestinationRow,
  AdminIssueRow,
  AdminPoiDetail,
  AdminPoiRow,
  AdminIdentity,
  SyncBatchRow,
  ImportApplyResult,
  ImportPreviewResult,
  GeocodeResult,
  EnrichResult,
} from '@zhilv/contracts';
import {
  calibrateSchema,
  createDestinationSchema,
  createPoiSchema,
  handleIssueSchema,
  poiFieldSchema,
  updateDestinationSchema,
  updatePoiSchema,
  updateTagsSchema,
  importApplySchema,
  importPreviewSchema,
} from '@zhilv/contracts';
import { parseOrThrow } from '../../shared/common/validate';
import { AdminGuard, CurrentAdmin, RequirePermission } from '../../shared/auth/admin.guard';
import { AdminContentService } from './admin-content.service';
import { AdminImportService } from './admin-import.service';
import { CoordinateService } from './coordinate.service';
import { EnrichService } from './enrich.service';

/** M14 内容库后台：城市、内容、字段校准、上下架、待校准清单、同步 */
@Controller('admin/v1')
@UseGuards(AdminGuard)
export class AdminContentController {
  constructor(
    private readonly content: AdminContentService,
    private readonly importer: AdminImportService,
    private readonly coordinates: CoordinateService,
    private readonly enricher: EnrichService,
  ) {}

  /* --------------------------------- 城市 --------------------------------- */

  @Get('destinations')
  @RequirePermission('content.poi.read')
  destinations(): Promise<AdminDestinationRow[]> {
    return this.content.listDestinations();
  }

  @Post('destinations')
  @HttpCode(200)
  @RequirePermission('content.poi.create')
  createDestination(
    @CurrentAdmin() admin: AdminIdentity,
    @Body() body: unknown,
  ): Promise<{ id: number }> {
    return this.content.createDestination(parseOrThrow(createDestinationSchema, body), admin.id);
  }

  @Patch('destinations/:id')
  @RequirePermission('content.poi.update')
  updateDestination(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.content.updateDestination(id, parseOrThrow(updateDestinationSchema, body), admin.id);
  }

  /* --------------------------------- 内容 --------------------------------- */

  @Get('pois')
  @RequirePermission('content.poi.read')
  pois(
    @Query('destinationId') destinationId?: string,
    @Query('type') poiType?: string,
    @Query('status') status?: string,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ items: AdminPoiRow[]; total: number }> {
    return this.content.listPois({
      destinationId: destinationId ? Number(destinationId) : undefined,
      poiType: poiType || undefined,
      status: status || undefined,
      keyword: keyword || undefined,
      page: Math.max(1, Number(page) || 1),
      pageSize: Math.min(50, Math.max(1, Number(pageSize) || 20)),
    });
  }

  @Get('pois/:id')
  @RequirePermission('content.poi.read')
  poi(@Param('id', ParseIntPipe) id: number): Promise<AdminPoiDetail> {
    return this.content.getPoi(id);
  }

  @Post('pois')
  @HttpCode(200)
  @RequirePermission('content.poi.create')
  createPoi(@CurrentAdmin() admin: AdminIdentity, @Body() body: unknown): Promise<{ id: number }> {
    return this.content.createPoi(parseOrThrow(createPoiSchema, body), admin.id);
  }

  @Patch('pois/:id')
  @RequirePermission('content.poi.update')
  updatePoi(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    return this.content.updatePoi(id, parseOrThrow(updatePoiSchema, body), admin.id);
  }

  /** 字段级校准（BR-05）；manualValue 传 null 即撤销 */
  @Patch('pois/:id/fields/:field')
  @RequirePermission('content.poi.calibrate')
  calibrate(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Param('field') rawField: string,
    @Body() body: unknown,
  ): Promise<{ field: string; sourceValue: string | null; manualValue: string | null }> {
    const parsed = poiFieldSchema.safeParse(rawField);
    if (!parsed.success) {
      throw new BadRequestException({
        code: ErrorCode.FieldNotCalibratable,
        message: `字段 ${rawField} 不支持人工校准`,
      });
    }
    const input = parseOrThrow(calibrateSchema, body);
    return this.content.calibrateField(id, parsed.data, input.manualValue, admin.id, input.note);
  }

  @Post('pois/:id/offline')
  @HttpCode(200)
  @RequirePermission('content.poi.publish')
  async offline(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    await this.content.setPoiStatus(id, 'offline', admin.id);
    return { ok: true };
  }

  @Post('pois/:id/online')
  @HttpCode(200)
  @RequirePermission('content.poi.publish')
  async online(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ ok: boolean }> {
    await this.content.setPoiStatus(id, 'visible', admin.id);
    return { ok: true };
  }

  @Put('pois/:id/tags')
  @RequirePermission('content.tag.manage')
  tags(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(updateTagsSchema, body);
    return this.content.replaceTags(id, input.tagIds, admin.id);
  }

  /* ------------------------------ 批量导入 ------------------------------ */

  @Post('pois/import/preview')
  @HttpCode(200)
  @RequirePermission('content.poi.create')
  importPreview(@Body() body: unknown): Promise<ImportPreviewResult> {
    const input = parseOrThrow(importPreviewSchema, body);
    return this.importer.preview(input.csv, input.updateExisting ?? false);
  }

  @Post('pois/import')
  @HttpCode(200)
  @RequirePermission('content.poi.create')
  importApply(
    @CurrentAdmin() admin: AdminIdentity,
    @Body() body: unknown,
  ): Promise<ImportApplyResult> {
    const input = parseOrThrow(importApplySchema, body);
    return this.importer.apply(input.csv, admin, input.updateExisting ?? false);
  }

  /* ------------------------------ 坐标补全 ------------------------------ */

  @Post('pois/geocode')
  @HttpCode(200)
  @RequirePermission('content.poi.update')
  fillCoordinates(@CurrentAdmin() admin: AdminIdentity): Promise<GeocodeResult> {
    return this.coordinates.fillMissing(50, admin.id);
  }

  /** 用高德补齐缺失字段并写入地点页外链 */
  @Post('pois/enrich')
  @HttpCode(200)
  @RequirePermission('content.poi.update')
  enrichPois(@CurrentAdmin() admin: AdminIdentity): Promise<EnrichResult> {
    return this.enricher.enrich(50, admin.id);
  }

  /* ------------------------------ 待校准清单 ------------------------------ */

  @Get('issues')
  @RequirePermission('content.issue.read')
  issues(@Query('status') status?: string): Promise<AdminIssueRow[]> {
    return this.content.listIssues(status || undefined);
  }

  @Patch('issues/:id')
  @RequirePermission('content.issue.handle')
  handleIssue(
    @CurrentAdmin() admin: AdminIdentity,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(handleIssueSchema, body);
    return this.content.handleIssue(id, input.action, admin.id);
  }

  /* -------------------------------- 三方同步 -------------------------------- */

  @Get('sync-batches')
  @RequirePermission('content.sync.read')
  syncBatches(): Promise<SyncBatchRow[]> {
    return this.content.listSyncBatches();
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermission('content.sync.trigger')
  sync(@CurrentAdmin() admin: AdminIdentity): Promise<{ batchId: number; updated: number; skipped: number }> {
    return this.content.runSync(admin.id);
  }
}
