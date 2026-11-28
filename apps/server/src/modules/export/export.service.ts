import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { ExportAccepted, ExportRecord } from '@zhilv/contracts';
import { ExportRepository, type ExportRow } from './export.repository';
import { PdfService } from './pdf.service';
import { renderTripHtml } from './export-html';
import { TripService } from '../planning/trip.service';
import { S3Service } from '../../shared/storage/s3.module';
import { QueueService, TaskService, EXPORT_JOB } from '../../shared/queue/queue.module';

/** M13 导出：提交任务 → worker 渲染 PDF 并上传 → 返回下载地址 */
@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    private readonly repo: ExportRepository,
    private readonly pdf: PdfService,
    private readonly trips: TripService,
    private readonly s3: S3Service,
    private readonly tasks: TaskService,
    private readonly queue: QueueService,
  ) {}

  async requestExport(tripId: number, userId: number): Promise<ExportAccepted> {
    // 先校验可见性，避免为无权行程排队
    await this.trips.getDetail(tripId, userId);
    const taskId = await this.tasks.create('queued');
    await this.queue.add(EXPORT_JOB, { taskId, tripId, userId });
    this.logger.log(`导出任务已入队 taskId=${taskId} tripId=${tripId}`);
    return { taskId, status: 'running' };
  }

  /** 由 worker 调用 */
  async runExport(taskId: number, tripId: number, userId: number): Promise<void> {
    try {
      await this.tasks.progress(taskId, 30, 'rendering');
      const detail = await this.trips.getDetail(tripId, userId);
      const html = renderTripHtml(detail);

      await this.tasks.progress(taskId, 60, 'converting');
      const pdf = await this.pdf.render(html);

      const key = `exports/${tripId}/${Date.now()}-${userId}.pdf`;
      await this.s3.put(key, pdf, 'application/pdf');

      const row = await this.repo.create({
        tripId,
        userId,
        filePath: key,
        fileSize: pdf.length,
      });

      await this.tasks.succeed(taskId, { exportId: row.id });
      this.logger.log(`导出完成 tripId=${tripId} exportId=${row.id} 大小=${pdf.length}`);
    } catch (error) {
      const message = (error as Error).message ?? '导出失败';
      this.logger.error(`导出失败 taskId=${taskId}: ${message}`);
      await this.tasks.fail(taskId, ErrorCode.ExportFailed, message);
      throw error;
    }
  }

  async listExports(tripId: number, userId: number): Promise<ExportRecord[]> {
    await this.trips.getDetail(tripId, userId);
    const rows = await this.repo.listByTrip(tripId, userId);
    return Promise.all(rows.map((row) => this.toRecord(row)));
  }

  /** 下载：仅导出人可下（他人一律 404，不暴露文件存在） */
  async getDownloadUrl(exportId: number, userId: number): Promise<string> {
    const row = await this.repo.findById(exportId);
    if (!row || Number(row.user_id) !== userId) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '导出文件不存在' });
    }
    return this.s3.signedUrl(row.file_path, 300);
  }

  private async toRecord(row: ExportRow): Promise<ExportRecord> {
    const fileName = `知旅-${row.trip_id}-${row.id}.pdf`;
    return {
      id: Number(row.id),
      tripId: Number(row.trip_id),
      fileName,
      fileSize: row.file_size === null ? null : Number(row.file_size),
      createdAt: row.created_at.toISOString(),
      downloadUrl: `/api/v1/exports/${row.id}/download`,
    };
  }
}