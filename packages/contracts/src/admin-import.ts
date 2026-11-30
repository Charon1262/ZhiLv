/**
 * 内容批量导入（M14 补充）。
 * 用 CSV 而不是 Excel：不用引第三方解析库，运营从 Excel 导出 CSV 即可。
 */

import { z } from 'zod';

export const importPreviewSchema = z.object({
  /** CSV 文本，含表头 */
  csv: z.string().trim().min(1, '请粘贴或选择 CSV 内容').max(2_000_000),
  /** 预览时按此策略展示动作（create / update / skip），与实际导入保持一致 */
  updateExisting: z.boolean().optional(),
});

export const importApplySchema = z.object({
  csv: z.string().trim().min(1).max(2_000_000),
  /** true 时同城同名内容会被更新，false 则跳过 */
  updateExisting: z.boolean().optional(),
});

export type ImportPreviewInput = z.infer<typeof importPreviewSchema>;
export type ImportApplyInput = z.infer<typeof importApplySchema>;

/** CSV 表头（中文，运营直接用 Excel 列名） */
export const IMPORT_COLUMNS = [
  '城市',
  '类型',
  '名称',
  '地址',
  '开放时间',
  '建议时长',
  '人均价格',
  '标签',
  '封面图',
  '状态',
  '纬度',
  '经度',
] as const;

export interface ImportRow {
  /** CSV 里的行号（从 1 开始，含表头） */
  line: number;
  city: string;
  poiType: string;
  name: string;
  address: string | null;
  openHours: string | null;
  suggestedMinutes: number | null;
  avgCost: string;
  tags: string[];
  coverUrl: string | null;
  status: 'visible' | 'offline';
  lat: number | null;
  lng: number | null;
  /** 校验失败原因；为空表示可导入 */
  errors: string[];
  /** 同城同名已存在时的处理动作 */
  action: 'create' | 'update' | 'skip';
  /** 已存在内容的 id（action=update/skip 时有值） */
  existingId: number | null;
}

export interface ImportPreviewResult {
  total: number;
  valid: number;
  invalid: number;
  /** 城市名不在 destination 表里的，统一列出便于运营补建 */
  unknownCities: string[];
  /** 未知标签（不会阻止导入，只跳过该标签） */
  unknownTags: string[];
  rows: ImportRow[];
}

export interface ImportApplyResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: Array<{ line: number; reason: string }>;
}
