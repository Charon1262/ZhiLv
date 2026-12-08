import { createApiClient } from '@zhilv/api-client';
import type {
  AdminDestinationRow,
  AdminIdentity,
  AdminIntroFilter,
  AdminIntroRow,
  AdminIssueRow,
  AdminLinkRow,
  AdminLoginResult,
  AdminOverview,
  AdminPoiDetail,
  AdminPoiRow,
  AdminTipDetail,
  AdminReasonRuleRow,
  AdminTagRow,
  AdminTipRow,
  ImportApplyResult,
  ImportPreviewResult,
  GeocodeResult,
  AdminUserRow,
  AuditLogRow,
  DashboardMetrics,
  IntroBatchAccepted,
  IntroGenerateInput,
  IntroReviewInput,
  IntroReviewResult,
  IntroStatus,
  LinkCheckResult,
  LinkFillResult,
  LinkStats,
  SyncBatchRow,
  TaskState,
} from '@zhilv/contracts';

const TOKEN_KEY = 'zhilv.admin.token';

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export const http = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE ?? '/api',
  getToken: getAdminToken,
  onUnauthorized: () => setAdminToken(null),
});

export function adminLogin(username: string, password: string): Promise<AdminLoginResult> {
  return http.post<AdminLoginResult>('/admin/v1/auth/login', { username, password });
}

export function adminSession(): Promise<AdminIdentity> {
  return http.get<AdminIdentity>('/admin/v1/auth/session');
}

export function adminLogout(): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>('/admin/v1/auth/logout', {});
}

export function fetchOverview(): Promise<AdminOverview> {
  return http.get<AdminOverview>('/admin/v1/overview');
}
/* ---------------------------- M14 内容库 ---------------------------- */

export function fetchDestinations(): Promise<AdminDestinationRow[]> {
  return http.get<AdminDestinationRow[]>('/admin/v1/destinations');
}

export function fetchPois(params: {
  destinationId?: number;
  type?: string;
  status?: string;
  /** 按介绍状态筛选；approved = 已有上线文案（库里没有这个状态值，后端按 intro is not null 处理） */
  introStatus?: AdminIntroFilter;
  keyword?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminPoiRow[]; total: number }> {
  const query = new URLSearchParams();
  if (params.destinationId) query.set('destinationId', String(params.destinationId));
  if (params.type) query.set('type', params.type);
  if (params.status) query.set('status', params.status);
  if (params.introStatus) query.set('introStatus', params.introStatus);
  if (params.keyword) query.set('keyword', params.keyword);
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return http.get<{ items: AdminPoiRow[]; total: number }>(`/admin/v1/pois?${query.toString()}`);
}

export function fetchPoiDetail(id: number): Promise<AdminPoiDetail> {
  return http.get<AdminPoiDetail>(`/admin/v1/pois/${id}`);
}

export function updatePoi(id: number, patch: Record<string, unknown>): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/pois/${id}`, patch);
}

export function calibrateField(
  id: number,
  field: string,
  manualValue: string | number | null,
): Promise<{ field: string; sourceValue: string | null; manualValue: string | null }> {
  return http.patch(`/admin/v1/pois/${id}/fields/${field}`, { manualValue });
}

export function setPoiStatus(id: number, action: 'online' | 'offline'): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/admin/v1/pois/${id}/${action}`, {});
}

export function fetchIssues(status?: string): Promise<AdminIssueRow[]> {
  const query = status ? `?status=${status}` : '';
  return http.get<AdminIssueRow[]>(`/admin/v1/issues${query}`);
}

export function handleIssue(id: number, action: 'resolve' | 'ignore'): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/issues/${id}`, { action });
}

export function fetchSyncBatches(): Promise<SyncBatchRow[]> {
  return http.get<SyncBatchRow[]>('/admin/v1/sync-batches');
}

export function runSync(): Promise<{ batchId: number; updated: number; skipped: number }> {
  return http.post('/admin/v1/sync', {});
}

/* ---------------------------- M16 贴士 ---------------------------- */

export function fetchTips(status?: string): Promise<AdminTipRow[]> {
  const query = status ? `?status=${status}` : '';
  return http.get<AdminTipRow[]>(`/admin/v1/tips${query}`);
}

export function fetchTipDetail(id: number): Promise<AdminTipDetail> {
  return http.get<AdminTipDetail>(`/admin/v1/tips/${id}`);
}

export function createTip(input: Record<string, unknown>): Promise<{ id: number }> {
  return http.post<{ id: number }>('/admin/v1/tips', input);
}

export function updateTip(id: number, patch: Record<string, unknown>): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/tips/${id}`, patch);
}

export function setTipTargets(
  id: number,
  targets: Array<{ targetType: 'destination' | 'poi'; targetId: number }>,
): Promise<{ ok: boolean }> {
  return http.put<{ ok: boolean }>(`/admin/v1/tips/${id}/targets`, { targets });
}

/* ---------------------------- M17 外链 ---------------------------- */

export function fetchLinks(params: { status?: string } = {}): Promise<AdminLinkRow[]> {
  const query = params.status ? `?status=${params.status}` : '';
  return http.get<AdminLinkRow[]>(`/admin/v1/links${query}`);
}

export function fetchLinkStats(): Promise<LinkStats> {
  return http.get<LinkStats>('/admin/v1/links/stats');
}

export function createLink(input: Record<string, unknown>): Promise<{ id: number }> {
  return http.post<{ id: number }>('/admin/v1/links', input);
}

export function updateLink(id: number, patch: Record<string, unknown>): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/links/${id}`, patch);
}

export function deleteLink(id: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/admin/v1/links/${id}`);
}

export function checkLinks(): Promise<LinkCheckResult> {
  return http.post<LinkCheckResult>('/admin/v1/links/check', {});
}

/** 一键补全高德地点页外链；只补可确定性推导的链接，不生成猜测 URL */
export function fillAmapLinks(limit?: number): Promise<LinkFillResult> {
  return http.post<LinkFillResult>('/admin/v1/links/fill', limit === undefined ? {} : { limit });
}
/* ---------------------------- M19 / M20 ---------------------------- */

export function fetchDashboard(days = 7): Promise<DashboardMetrics> {
  return http.get<DashboardMetrics>(`/admin/v1/dashboard?days=${days}`);
}

export function fetchUsers(params: {
  keyword?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminUserRow[]; total: number }> {
  const query = new URLSearchParams();
  if (params.keyword) query.set('keyword', params.keyword);
  if (params.status) query.set('status', params.status);
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return http.get<{ items: AdminUserRow[]; total: number }>(`/admin/v1/users?${query.toString()}`);
}

export function setUserStatus(id: number, action: 'enable' | 'disable'): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/admin/v1/users/${id}/${action}`, {});
}

export function fetchAuditLogs(params: {
  actorType?: string;
  action?: string;
  result?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AuditLogRow[]; total: number }> {
  const query = new URLSearchParams();
  if (params.actorType) query.set('actorType', params.actorType);
  if (params.action) query.set('action', params.action);
  if (params.result) query.set('result', params.result);
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return http.get<{ items: AuditLogRow[]; total: number }>(`/admin/v1/audit-logs?${query.toString()}`);
}
/* ---------------------------- M15 标签与理由 ---------------------------- */

export function fetchAdminTags(): Promise<AdminTagRow[]> {
  return http.get<AdminTagRow[]>('/admin/v1/tags');
}

export function createTag(input: {
  domain: string;
  name: string;
  sortOrder?: number;
}): Promise<{ id: number }> {
  return http.post<{ id: number }>('/admin/v1/tags', input);
}

export function updateTag(
  id: number,
  patch: { name?: string; sortOrder?: number; status?: string },
): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/tags/${id}`, patch);
}

export function deleteTag(id: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/admin/v1/tags/${id}`);
}

export function fetchReasonRules(): Promise<AdminReasonRuleRow[]> {
  return http.get<AdminReasonRuleRow[]>('/admin/v1/reason-rules');
}

export function createReasonRule(input: {
  combo: Record<string, string[]>;
  reasonText: string;
  priority?: number;
  status?: string;
}): Promise<{ id: number }> {
  return http.post<{ id: number }>('/admin/v1/reason-rules', input);
}

export function updateReasonRule(
  id: number,
  patch: { combo?: Record<string, string[]>; reasonText?: string; priority?: number; status?: string },
): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/admin/v1/reason-rules/${id}`, patch);
}

export function deleteReasonRule(id: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/admin/v1/reason-rules/${id}`);
}
/* ---------------------------- M14 批量导入 ---------------------------- */

export function previewImport(csv: string, updateExisting = false): Promise<ImportPreviewResult> {
  return http.post<ImportPreviewResult>('/admin/v1/pois/import/preview', { csv, updateExisting });
}

export function applyImport(csv: string, updateExisting = false): Promise<ImportApplyResult> {
  return http.post<ImportApplyResult>('/admin/v1/pois/import', { csv, updateExisting });
}

export function importTemplateCsv(): string {
  return [
    '城市,类型,名称,地址,开放时间,建议时长,人均价格,标签,封面图,状态,纬度,经度',
    '杭州,景点,西溪湿地,杭州市余杭区,08:00-17:30,120,80,自然|亲子,,上架,30.2741,120.0810',
    '苏州,餐饮,松鹤楼,观前街,10:30-21:00,60,120,美食|人文,,上架,31.3110,120.6220',
  ].join('\n');
}
/* ---------------------------- 坐标补全 ---------------------------- */

export function fillCoordinates(): Promise<GeocodeResult> {
  return http.post<GeocodeResult>('/admin/v1/pois/geocode', {});
}
/* ---------------------------- 景点介绍生成与审核 ---------------------------- */

/** 按城市起批量生成任务；`total=0` 表示该城市没有待补介绍的点位（`taskId` 为 0） */
export function generateIntros(input: IntroGenerateInput): Promise<IntroBatchAccepted> {
  return http.post<IntroBatchAccepted>('/admin/v1/pois/intro/generate', input);
}

/** 待审 / 已驳回列表；status 缺省时由后端按 pending 处理 */
export function fetchIntros(params: {
  status?: IntroStatus;
  destinationId?: number;
  page?: number;
  pageSize?: number;
}): Promise<{ items: AdminIntroRow[]; total: number; page: number; pageSize: number }> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.destinationId) query.set('destinationId', String(params.destinationId));
  query.set('page', String(params.page ?? 1));
  query.set('pageSize', String(params.pageSize ?? 20));
  return http.get<{ items: AdminIntroRow[]; total: number; page: number; pageSize: number }>(
    `/admin/v1/pois/intros?${query.toString()}`,
  );
}

/** 通过（可带改写文本）或驳回；状态冲突由后端返回 14003 */
export function reviewIntro(poiId: number, input: IntroReviewInput): Promise<IntroReviewResult> {
  return http.post<IntroReviewResult>(`/admin/v1/pois/${poiId}/intro/review`, input);
}

/** 后台任务进度（批量生成等异步任务） */
export function fetchTask(taskId: number): Promise<TaskState> {
  return http.get<TaskState>(`/admin/v1/tasks/${taskId}`);
}
