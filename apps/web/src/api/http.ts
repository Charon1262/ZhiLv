import { createApiClient } from '@zhilv/api-client';
import type {
  AgreementInfo,
  AnalyticsEventInput,
  AvatarUploadResult,
  DeactivationInfo,
  GenerateAccepted,
  HomePayload,
  LoginInput,
  LoginResult,
  PlanOptions,
  Preferences,
  PreferencesInput,
  Profile,
  RebindPhoneResult,
  RequestCodeResult,
  SessionInfo,
  ChatConfirmResult,
  DestinationItem,
  ProposalDetail,
  FavoriteItem,
  PoiCard,
  PoiCoverItem,
  DestinationWeather,
  PoiDetail,
  TagGroupsResponse,
  TipCard,
  InvitationInfo,
  InvitationPreview,
  JoinTripResult,
  TripMemberInfo,
  ChatSessionDetail,
  ChatTurnResult,
  ChatMessagePayload,
  BudgetAdjustResult,
  GuideConfirmInput,
  GuideConfirmResult,
  GuideParseResult,
  NodeCandidate,
  TaskState,
  TripChangeEntry,
  DeletedTripEntry,
  TripChecklist,
  TripCoverItem,
  TripDetail,
  TripListEntry,
  TripNode,
  UpdateProfileInput,
  ValidationResult,
} from '@zhilv/contracts';

const TOKEN_KEY = 'zhilv.token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/**
 * 全局唯一的 api 客户端。
 * baseUrl 走 Vite 代理（/api -> http://127.0.0.1:3000）。
 */
export const http = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE ?? '/api',
  getToken,
  onUnauthorized: () => {
    setToken(null);
  },
});

export interface HealthPayload {
  status: string;
  uptimeSeconds: number;
  checks: {
    database: { ok: boolean };
    redis: { ok: boolean };
  };
  version: string;
}

export function fetchHealth(): Promise<HealthPayload> {
  return http.get<HealthPayload>('/v1/health');
}

/* ---------- M01 账号与身份 ---------- */

export function fetchAgreement(): Promise<AgreementInfo> {
  return http.get<AgreementInfo>('/v1/agreements/current');
}

export function requestLoginCode(phone: string): Promise<RequestCodeResult> {
  return http.post<RequestCodeResult>('/v1/auth/code', { phone });
}

export function loginByCode(payload: LoginInput): Promise<LoginResult> {
  return http.post<LoginResult>('/v1/auth/login', payload);
}

export function fetchSession(): Promise<SessionInfo> {
  return http.get<SessionInfo>('/v1/auth/session');
}

export function logoutSession(): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>('/v1/auth/logout');
}

/* ---------- M02 个人中心 ---------- */

export function fetchProfile(): Promise<Profile> {
  return http.get<Profile>('/v1/me');
}

export function updateProfile(input: UpdateProfileInput): Promise<Profile> {
  return http.patch<Profile>('/v1/me', input);
}

export function rebindPhone(phone: string, code: string): Promise<RebindPhoneResult> {
  return http.post<RebindPhoneResult>('/v1/me/phone/rebind', { phone, code });
}

export function fetchPreferences(): Promise<Preferences> {
  return http.get<Preferences>('/v1/me/preferences');
}

export function savePreferences(input: PreferencesInput): Promise<Preferences> {
  return http.put<Preferences>('/v1/me/preferences', input);
}

export function requestDeactivation(): Promise<DeactivationInfo> {
  return http.post<DeactivationInfo>('/v1/me/deactivate', {});
}

export function cancelDeactivation(): Promise<Profile> {
  return http.post<Profile>('/v1/me/deactivate/cancel', {});
}

/* ---------- M03 首页聚合 ---------- */

export function fetchHome(): Promise<HomePayload> {
  return http.get<HomePayload>('/v1/home');
}

/* ---------- M04 条件输入 ---------- */

export function fetchPlanOptions(): Promise<PlanOptions> {
  return http.get<PlanOptions>('/v1/plan/options');
}

/* ---------- M07 生成 / M08 展示 ---------- */

export function generateTrip(condition: unknown): Promise<GenerateAccepted> {
  return http.post<GenerateAccepted>('/v1/trips/generate', { source: 'form', condition });
}

export function fetchTask(taskId: number): Promise<TaskState> {
  return http.get<TaskState>(`/v1/tasks/${taskId}`);
}

export function fetchTrips(): Promise<TripListEntry[]> {
  return http.get<TripListEntry[]>('/v1/trips');
}

export function fetchTrip(tripId: number): Promise<TripDetail> {
  return http.get<TripDetail>(`/v1/trips/${tripId}`);
}
/* ---------- M08 编辑 ---------- */

export function confirmTrip(tripId: number): Promise<TripDetail> {
  return http.post<TripDetail>(`/v1/trips/${tripId}/confirm`, {});
}

export function updateTripTitle(tripId: number, title: string): Promise<TripDetail> {
  return http.patch<TripDetail>(`/v1/trips/${tripId}`, { title });
}

export function deleteTrip(tripId: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/v1/trips/${tripId}`);
}

export function copyTrip(tripId: number): Promise<{ tripId: number }> {
  return http.post<{ tripId: number }>(`/v1/trips/${tripId}/copy`, {});
}

export function fetchChanges(tripId: number): Promise<TripChangeEntry[]> {
  return http.get<TripChangeEntry[]>(`/v1/trips/${tripId}/changes`);
}

export function updateNode(
  tripId: number,
  nodeId: number,
  input: { startTime?: string; durationMinutes?: number; costAmount?: string; name?: string; allowOverBudget?: boolean },
): Promise<{ node: TripNode; validation: ValidationResult }> {
  return http.patch<{ node: TripNode; validation: ValidationResult }>(
    `/v1/trips/${tripId}/nodes/${nodeId}`,
    input,
  );
}

export function removeNode(tripId: number, nodeId: number): Promise<ValidationResult> {
  return http.del<ValidationResult>(`/v1/trips/${tripId}/nodes/${nodeId}`);
}

export function fetchCandidates(tripId: number, nodeId: number): Promise<NodeCandidate[]> {
  return http.get<NodeCandidate[]>(`/v1/trips/${tripId}/nodes/${nodeId}/candidates`);
}

/**
 * 时间轴封面：按天实时取高德图（只展示，不落库不缓存，04 §3.22）。
 * 只覆盖「没有自有封面」的节点，返回里没有的 poiId 保持占位即可。
 */
export function fetchTripCovers(tripId: number, dayId: number): Promise<TripCoverItem[]> {
  return http.get<TripCoverItem[]>(`/v1/trips/${tripId}/covers?dayId=${dayId}`);
}

export function replaceNode(
  tripId: number,
  nodeId: number,
  poiId: number,
  allowOverBudget = false,
): Promise<{ node: TripNode; validation: ValidationResult }> {
  return http.post<{ node: TripNode; validation: ValidationResult }>(
    `/v1/trips/${tripId}/nodes/${nodeId}/replace`,
    { poiId, allowOverBudget },
  );
}

/* ---------- M07 校验与超预算调整（D11–D16） ---------- */

/**
 * 实时校验：编辑节点后重新调用，拿到最新的预算与调整建议。
 * 建议由服务端按当前节点算，不是生成时的快照（D13）。
 */
export function validateTrip(tripId: number): Promise<ValidationResult> {
  return http.post<ValidationResult>(`/v1/trips/${tripId}/validate`, {});
}

/** 应用勾选的预算调整动作；服务端复核不过的进 skipped，不整体回滚 */
export function adjustBudget(tripId: number, actionIds: string[]): Promise<BudgetAdjustResult> {
  return http.post<BudgetAdjustResult>(`/v1/trips/${tripId}/budget-adjust`, { actionIds });
}
/* ---------- M05 对话 / M06 导入 ---------- */

export function createChatSession(): Promise<ChatSessionDetail & { canConfirm: boolean }> {
  return http.post('/v1/chat/sessions', {});
}

export function sendChatMessage(sessionId: number, text: string): Promise<ChatTurnResult> {
  return http.post<ChatTurnResult>(`/v1/chat/sessions/${sessionId}/messages`, { text });
}

export function confirmChat(sessionId: number): Promise<ChatConfirmResult> {
  return http.post<ChatConfirmResult>(`/v1/chat/sessions/${sessionId}/confirm`, {});
}

export function parseGuide(text: string): Promise<GuideParseResult> {
  return http.post<GuideParseResult>('/v1/guide-imports', { text, sourceType: 'text' });
}

/**
 * 链接导入：与 parseGuide 同一接口，按 sourceType 分支。
 * `link` 可以是整段小红书分享文案，由服务端提取其中的链接（设计 07 §5.1 / §6.4）。
 */
export function parseGuideLink(link: string): Promise<GuideParseResult> {
  return http.post<GuideParseResult>('/v1/guide-imports', { sourceType: 'link', link });
}

/**
 * 确认导入：只回传用户勾选的点位 key 与用户自己补齐的条件（日期 / 天数 / 人数 / 预算必填）。
 * 返回的 condition 已含 anchorPlaces，直接作为表单页草案。
 */
export function confirmGuide(importId: number, input: GuideConfirmInput): Promise<GuideConfirmResult> {
  return http.post<GuideConfirmResult>(`/v1/guide-imports/${importId}/confirm`, input);
}
/* ---------- M10 协作 ---------- */

export function fetchMembers(tripId: number): Promise<TripMemberInfo[]> {
  return http.get<TripMemberInfo[]>(`/v1/trips/${tripId}/members`);
}

export function fetchInvitation(tripId: number): Promise<InvitationInfo | null> {
  return http.get<InvitationInfo | null>(`/v1/trips/${tripId}/invitations`);
}

export function createInvitation(tripId: number): Promise<InvitationInfo> {
  return http.post<InvitationInfo>(`/v1/trips/${tripId}/invitations`, {});
}

export function removeMember(tripId: number, userId: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/v1/trips/${tripId}/members/${userId}`);
}

export function transferOwner(tripId: number, toUserId: number): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/v1/trips/${tripId}/transfer`, { toUserId });
}

export function previewInvitation(code: string): Promise<InvitationPreview> {
  return http.post<InvitationPreview>('/v1/invitations/preview', { code });
}

export function acceptInvitation(code: string): Promise<JoinTripResult> {
  return http.post<JoinTripResult>('/v1/invitations/accept', { code });
}
/* ---------- M11 浏览与收藏 / M12 贴士 ---------- */

export function fetchDestinations(): Promise<DestinationItem[]> {
  return http.get<DestinationItem[]>('/v1/destinations');
}

export function fetchDestinationPois(destinationId: number, poiType?: string): Promise<PoiCard[]> {
  const query = poiType ? `?type=${poiType}` : '';
  return http.get<PoiCard[]>(`/v1/destinations/${destinationId}/pois${query}`);
}

export function fetchPoi(poiId: number): Promise<PoiDetail> {
  return http.get<PoiDetail>(`/v1/pois/${poiId}`);
}

/**
 * 列表卡片封面：只给没有自有封面的点位实时取高德图（08 §17，04 §3.23）。
 * 一次最多 6 个；返回里没有的 id 保持占位，不是错误。
 */
export function fetchPoiCovers(poiIds: number[]): Promise<PoiCoverItem[]> {
  return http.get<PoiCoverItem[]>(`/v1/pois/covers?ids=${poiIds.join(',')}`);
}

export function fetchTagGroups(): Promise<TagGroupsResponse> {
  return http.get<TagGroupsResponse>('/v1/tags');
}

export function fetchFavorites(): Promise<FavoriteItem[]> {
  return http.get<FavoriteItem[]>('/v1/favorites');
}

export function addFavorite(input: {
  targetType: 'poi' | 'trip';
  targetId: number;
  note?: string;
  category?: string;
}): Promise<{ id: number }> {
  return http.post<{ id: number }>('/v1/favorites', input);
}

export function removeFavorite(favoriteId: number): Promise<{ ok: boolean }> {
  return http.del<{ ok: boolean }>(`/v1/favorites/${favoriteId}`);
}

export function fetchDestinationTips(destinationId: number): Promise<TipCard[]> {
  return http.get<TipCard[]>(`/v1/destinations/${destinationId}/tips`);
}

export function fetchTripTips(tripId: number): Promise<TipCard[]> {
  return http.get<TipCard[]>(`/v1/trips/${tripId}/tips`);
}

export function dismissTripTip(tripId: number, tipId: number): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/v1/trips/${tripId}/tips/${tipId}/dismiss`, {});
}
/* ---------- M09 AI 调整提案 ---------- */

export function createProposal(tripId: number, instruction: string): Promise<ProposalDetail> {
  return http.post<ProposalDetail>(`/v1/trips/${tripId}/proposals`, { instruction });
}

export function fetchPendingProposal(tripId: number): Promise<ProposalDetail | null> {
  return http.get<ProposalDetail | null>(`/v1/trips/${tripId}/proposals`);
}

export function applyProposal(proposalId: number): Promise<unknown> {
  return http.post<unknown>(`/v1/proposals/${proposalId}/apply`, {});
}

export function rejectProposal(proposalId: number): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/v1/proposals/${proposalId}/reject`, {});
}
/* ---------- 头像 ---------- */

export function uploadAvatar(dataUrl: string): Promise<AvatarUploadResult> {
  return http.post<AvatarUploadResult>('/v1/me/avatar', { dataUrl });
}
/* ---------------------------- 行前准备清单 ---------------------------- */

export function fetchChecklist(tripId: number): Promise<TripChecklist> {
  return http.get<TripChecklist>(`/v1/trips/${tripId}/checklist`);
}

export function updateChecklistItem(
  tripId: number,
  itemId: number,
  checked: boolean,
): Promise<{ ok: boolean }> {
  return http.patch<{ ok: boolean }>(`/v1/trips/${tripId}/checklist/${itemId}`, { checked });
}
/* ---------------------------- 最近删除 ---------------------------- */

export function fetchDeletedTrips(): Promise<DeletedTripEntry[]> {
  return http.get<DeletedTripEntry[]>('/v1/trips/deleted');
}

export function restoreTrip(tripId: number): Promise<{ ok: boolean }> {
  return http.post<{ ok: boolean }>(`/v1/trips/${tripId}/restore`, {});
}

/* ---------------------------- 天气 ---------------------------- */

export function fetchWeather(input: {
  destinationId?: number;
  city?: string;
}): Promise<DestinationWeather> {
  const query = input.destinationId
    ? `destinationId=${input.destinationId}`
    : `city=${encodeURIComponent(input.city ?? '')}`;
  return http.get<DestinationWeather>(`/v1/weather?${query}`);
}

/* ---------------------------- 埋点上报（M20 / 04 §3.21） ---------------------------- */

/**
 * 前端行为埋点：fire-and-forget，失败静默。
 *
 * 用 fetch + keepalive 而不是 navigator.sendBeacon：sendBeacon 无法带 Authorization 头，
 * 而登录态事件必须归到用户。keepalive 同样保证页面跳转/关闭时请求不中断。
 */
export function reportEvent(input: AnalyticsEventInput): void {
  const base = import.meta.env.VITE_API_BASE ?? '/api';
  const token = getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  void fetch(`${base}/v1/events`, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
    keepalive: true,
  }).catch(() => {
    // 埋点失败不得影响用户操作
  });
}