/**
 * 导出（M13）契约。
 */

export interface ExportRecord {
  id: number;
  tripId: number;
  fileName: string;
  fileSize: number | null;
  createdAt: string;
  downloadUrl: string;
}

export interface ExportAccepted {
  taskId: number;
  status: 'running';
}

/** 任务完成后返回的记录摘要 */
export interface ExportTaskResult {
  exportId: number;
}
