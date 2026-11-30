/**
 * 治理看板（M20）与日志/账号（M19）契约。
 */

export interface AdminUserRow {
  id: number;
  nickname: string;
  phoneMasked: string | null;
  status: string;
  createdAt: string;
  tripCount: number;
  lastActiveAt: string | null;
}

export interface AuditLogRow {
  id: number;
  actorId: number | null;
  actorType: string;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: number | null;
  result: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardMetrics {
  overview: {
    users: number;
    trips: number;
    pois: number;
    openIssues: number;
  };
  /** 生成 → 保存 → 导出 漏斗 */
  funnel: {
    generated: number;
    saved: number;
      saveRate: number;
    };
  /** 输入方式分布 */
  sources: Array<{ source: string; count: number }>;
  /** 近 N 天每日生成与保存数 */
  trend: Array<{ date: string; generated: number; saved: number }>;
  /** 内容健康度 */
  content: {
    total: number;
    visible: number;
    missingCover: number;
    missingOpenHours: number;
    calibratedFields: number;
    openIssues: number;
    lastSyncAt: string | null;
    lastSyncStatus: string | null;
  };
}
