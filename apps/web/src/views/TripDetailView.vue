<template>
  <div class="zl-page detail">
    <router-link to="/trips" class="back">← 全部行程</router-link>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="6" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <template v-else-if="trip">
      <header class="head">
        <h1 class="head__title">{{ trip.title }}</h1>
        <p class="zl-muted">{{ trip.startDate }} ~ {{ trip.endDate }} · {{ trip.dayCount }} 天 · {{ trip.cities }}</p>
        <div class="head__tags">
          <span class="tag">{{ statusText(trip.status) }}</span>
          <span v-if="trip.status === 'draft'" class="tag tag--muted">草稿，仅自己可见</span>
        </div>
      </header>

      <!-- 草稿：保存为正式 -->
      <section v-if="trip.status === 'draft' && trip.myRole === 'owner'" class="zl-card save">
        <div>
          <p class="save__title">保存为我的行程</p>
          <p class="zl-muted">保存后才能邀请同行人一起编辑</p>
        </div>
        <van-button size="small" type="primary" :loading="busy" @click="confirm">保存</van-button>
      </section>

      <!-- 导出 -->
      <section class="zl-card export">
        <div>
          <p class="export__title">导出 PDF</p>
          <p class="zl-muted">生成固定版式的行程单，可离线查看或打印</p>
        </div>
        <van-button size="small" type="primary" plain :loading="exporting" @click="doExport">
          导出
        </van-button>
      </section>

      <!-- 场景贴士（当天可关，M12） -->
      <section v-if="tips.length > 0" class="zl-card tips">
        <div class="zl-row">
          <h2 class="sec__title">出行贴士</h2>
          <span class="zl-muted">{{ tips.length }} 条</span>
        </div>
        <div v-for="tip in tips" :key="tip.id" class="tip">
          <div class="tip__body">
            <p class="tip__title">{{ tip.title }}</p>
            <p class="zl-muted">{{ tip.content }}</p>
          </div>
          <button class="tip__close" @click="closeTip(tip.id)">×</button>
        </div>
      </section>

      <!-- 协作 -->
      <section class="zl-card">
        <div class="zl-row">
          <h2 class="sec__title">同行人</h2>
          <button v-if="trip.myRole === 'owner' && trip.status === 'confirmed'" class="link" @click="openCollab">
            邀请
          </button>
        </div>
        <div class="members">
          <span v-for="member in members" :key="member.userId" class="member">
            {{ member.nickname }}<em v-if="member.role === 'owner'">创建者</em>
          </span>
        </div>
      </section>

      <!-- 预算 -->
      <section class="zl-card">
        <div class="zl-row">
          <h2 class="sec__title">预算</h2>
          <span class="zl-muted">剩余 ¥{{ trip.budget.remaining }}</span>
        </div>
        <div class="bar">
          <div class="bar__fill" :style="{ width: usedPercent + '%' }" :class="{ 'bar__fill--over': budgetOver }" />
        </div>
        <p class="zl-muted">已安排 ¥{{ trip.budget.spent }} / 总预算 ¥{{ trip.budget.amount }}</p>
        <p v-if="budgetOver" class="warn">已超出预算 ¥{{ (Number(trip.budget.spent) - Number(trip.budget.amount)).toFixed(2) }}</p>
      </section>

      <!-- 约束报告 -->
      <section class="zl-card">
        <div class="zl-row">
          <h2 class="sec__title">方案说明</h2>
          <button class="link" @click="openChanges">变更记录</button>
        </div>
        <ul class="report">
          <li v-for="item in trip.constraintReport.items" :key="item.name" class="report__item">
            <span :class="['dot', item.satisfied ? '' : 'dot--warn']" />
            <span class="report__name">{{ item.name }}</span>
            <span class="report__text">{{ item.reason }}</span>
          </li>
        </ul>
        <div v-if="(trip.constraintReport.downgrades?.length ?? 0) > 0" class="downgrades">
          <p class="zl-muted">已自动降档：</p>
          <p v-for="(item, index) in trip.constraintReport.downgrades" :key="index" class="downgrade">
            {{ item.from }} → {{ item.to }}（省 ¥{{ item.saved }}）
          </p>
        </div>
      </section>

      <!-- 时间轴 -->
      <section v-for="day in trip.days" :key="day.id" class="day">
        <div class="day__head">
          <span class="day__index">D{{ day.dayIndex }}</span>
          <span class="day__date">{{ day.date }}</span>
          <span class="day__city">{{ day.cityLabel }}</span>
          <span class="day__cost">¥{{ day.dayCost }}</span>
        </div>

        <div class="nodes">
          <div v-for="node in day.nodes" :key="node.id" class="node" @click="openNode(node)">
            <div class="node__time">
              <span>{{ node.startTime }}</span>
              <span class="node__end">{{ node.endTime }}</span>
            </div>
            <div class="node__body">
              <p class="node__name">
                {{ node.name }}
                <span v-if="node.timeConfidence === 'estimate'" class="badge">时间为估算</span>
              </p>
              <p class="zl-muted">
                {{ typeText(node.nodeType) }}
                <template v-if="node.transport && node.transport.minutes > 0">
                  · {{ node.transport.mode }} {{ node.transport.minutes }} 分钟
                </template>
                <template v-if="node.costAmount !== '0.00'"> · ¥{{ node.costAmount }}</template>
              </p>
              <p v-if="node.reasonText" class="node__reason">{{ node.reasonText }}</p>
            </div>
          </div>
        </div>
      </section>

      <p class="foot zl-muted">点击任意节点可以调整时间、更换或删除。</p>
    </template>

    <!-- 节点操作 -->
    <van-action-sheet
      v-model:show="nodeSheet"
      :actions="nodeActions"
      cancel-text="取消"
      close-on-click-action
      @select="onNodeAction"
    />

    <!-- 换一个 -->
    <van-popup v-model:show="candidateSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">换一个</p>
        <p v-if="candidatesLoading" class="zl-muted">加载中…</p>
        <p v-else-if="candidates.length === 0" class="zl-muted">附近没有可替换的内容</p>
        <div
          v-for="item in candidates"
          :key="item.poiId"
          class="candidate"
          @click="applyReplace(item)"
        >
          <div>
            <p class="candidate__name">{{ item.name }}</p>
            <p class="zl-muted">建议 {{ item.suggestedMinutes }} 分钟 · 人均 ¥{{ item.avgCost }}</p>
          </div>
          <span :class="['delta', Number(item.budgetDelta) > 0 ? 'delta--up' : '']">
            {{ Number(item.budgetDelta) >= 0 ? '+' : '' }}{{ item.budgetDelta }}
          </span>
        </div>
      </div>
    </van-popup>

    <!-- 改时间 -->
    <van-popup v-model:show="timeSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">调整时间</p>
        <div class="time-row">
          <input v-model="timeDraft.start" type="time" class="time-input" />
          <input v-model.number="timeDraft.duration" type="number" min="15" max="480" class="time-input" />
          <span class="zl-muted">分钟</span>
        </div>
        <van-button block type="primary" :loading="busy" @click="applyTime">保存</van-button>
      </div>
    </van-popup>

    <!-- 邀请同行人 -->
    <van-popup v-model:show="collabSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">邀请同行人</p>

        <div v-if="invitation" class="invite">
          <p class="invite__code">{{ invitation.code }}</p>
          <p class="zl-muted">
            {{ invitation.memberCount }}/{{ invitation.maxMembers }} 人 · 有效期至
            {{ formatDate(invitation.expiresAt) }}
          </p>
          <div class="invite__actions">
            <van-button size="small" type="primary" plain @click="copyCode">复制邀请码</van-button>
            <van-button size="small" plain @click="resetCode">重置</van-button>
          </div>
        </div>
        <van-button v-else block type="primary" :loading="busy" @click="resetCode">生成邀请码</van-button>

        <div class="member-list">
          <div v-for="member in members" :key="member.userId" class="member-row">
            <span>{{ member.nickname }}<em v-if="member.role === 'owner'">创建者</em></span>
            <span v-if="member.role !== 'owner'" class="member-actions">
              <button class="link" @click="onTransfer(member)">转交</button>
              <button class="link link--danger" @click="onRemove(member)">移除</button>
            </span>
          </div>
        </div>
      </div>
    </van-popup>

    <!-- 变更记录 -->
    <van-popup v-model:show="changesSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">变更记录</p>
        <p v-if="changes.length === 0" class="zl-muted">还没有修改记录</p>
        <div v-for="item in changes" :key="item.id" class="change">
          <p class="change__type">{{ changeText(item.changeType) }}</p>
          <p class="zl-muted">{{ formatTime(item.createdAt) }} · {{ item.actorRole === 'owner' ? '创建者' : '成员' }}</p>
          <p v-if="item.before" class="change__detail">{{ changeDetail(item) }}</p>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { showConfirmDialog, showToast } from 'vant';
import type {
  InvitationInfo,
  NodeCandidate,
  TripChangeEntry,
  TripDetail,
  TripMemberInfo,
  TripNode,
} from '@zhilv/contracts';
import {
  confirmTrip,
  createInvitation,
  dismissTripTip,
  exportDownloadUrl,
  fetchCandidates,
  fetchChanges,
  fetchInvitation,
  fetchMembers,
  fetchTask,
  fetchTrip,
  fetchTripTips,
  removeMember,
  removeNode,
  replaceNode,
  requestExport,
  transferOwner,
  updateNode,
} from '@/api/http';

const route = useRoute();
const trip = ref<TripDetail | null>(null);
const loading = ref(true);
const error = ref('');
const busy = ref(false);

const nodeSheet = ref(false);
const activeNode = ref<TripNode | null>(null);
const nodeActions = [
  { name: '换一个', value: 'replace' },
  { name: '调整时间', value: 'time' },
  { name: '删除', value: 'remove', color: '#dc2626' },
];

const candidateSheet = ref(false);
const candidates = ref<NodeCandidate[]>([]);
const candidatesLoading = ref(false);

const timeSheet = ref(false);
const timeDraft = reactive({ start: '09:00', duration: 90 });

const changesSheet = ref(false);
const changes = ref<TripChangeEntry[]>([]);

const collabSheet = ref(false);
const members = ref<TripMemberInfo[]>([]);
const tips = ref<Array<{ id: number; title: string; content: string }>>([]);
const exporting = ref(false);
const invitation = ref<InvitationInfo | null>(null);

const tripId = computed(() => Number(route.params.id));

const budgetOver = computed(() => {
  if (!trip.value) return false;
  return Number(trip.value.budget.spent) > Number(trip.value.budget.amount);
});

const usedPercent = computed(() => {
  if (!trip.value) return 0;
  const spent = Number(trip.value.budget.spent);
  const amount = Number(trip.value.budget.amount);
  if (amount <= 0) return 0;
  return Math.min(100, Math.round((spent / amount) * 100));
});

function statusText(status: string): string {
  const map: Record<string, string> = {
    draft: '草稿',
    confirmed: '已确认',
    archived: '已归档',
    deleted: '已删除',
  };
  return map[status] ?? status;
}

function typeText(type: string): string {
  const map: Record<string, string> = {
    sight: '景点',
    food: '餐饮',
    stay: '住宿',
    transport: '交通',
  };
  return map[type] ?? type;
}

function changeText(type: string): string {
  const map: Record<string, string> = {
    node_add: '新增节点',
    node_remove: '删除节点',
    node_replace: '更换节点',
    node_move: '移动节点',
    node_time: '调整时间',
    condition_change: '修改行程信息',
  };
  return map[type] ?? type;
}

function changeDetail(item: TripChangeEntry): string {
  const before = (item.before ?? {}) as Record<string, unknown>;
  const after = (item.after ?? {}) as Record<string, unknown>;
  if (item.changeType === 'node_time') {
    return `${String(before.startTime ?? '')} → ${String(after.startTime ?? '')}`;
  }
  if (item.changeType === 'node_replace' || item.changeType === 'node_remove') {
    return String(before.name ?? '');
  }
  if (item.changeType === 'condition_change') {
    return `${String(before.title ?? '')} → ${String(after.title ?? '')}`;
  }
  return '';
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false });
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    if (!Number.isInteger(tripId.value) || tripId.value <= 0) throw new Error('行程编号不正确');
    trip.value = await fetchTrip(tripId.value);
  } catch (err) {
    error.value = `行程加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

async function confirm(): Promise<void> {
  busy.value = true;
  try {
    trip.value = await confirmTrip(tripId.value);
    showToast('已保存为我的行程');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

function openNode(node: TripNode): void {
  activeNode.value = node;
  nodeSheet.value = true;
}

async function onNodeAction(action: { value: string }): Promise<void> {
  const node = activeNode.value;
  if (!node) return;

  if (action.value === 'replace') {
    candidateSheet.value = true;
    candidatesLoading.value = true;
    try {
      candidates.value = await fetchCandidates(tripId.value, node.id);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      candidatesLoading.value = false;
    }
    return;
  }

  if (action.value === 'time') {
    timeDraft.start = node.startTime ?? '09:00';
    timeDraft.duration = node.durationMinutes ?? 90;
    timeSheet.value = true;
    return;
  }

  if (action.value === 'remove') {
    try {
      await showConfirmDialog({ title: '删除这个节点？', message: node.name });
    } catch {
      return;
    }
    busy.value = true;
    try {
      const validation = await removeNode(tripId.value, node.id);
      await load();
      showToast(validation.budget.over ? '已删除，注意预算已超' : '已删除');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      busy.value = false;
    }
  }
}

async function applyReplace(item: NodeCandidate): Promise<void> {
  const node = activeNode.value;
  if (!node) return;
  busy.value = true;
  try {
    await replaceNode(tripId.value, node.id, item.poiId);
    candidateSheet.value = false;
    await load();
    showToast('已更换');
  } catch (err) {
    const message = (err as Error).message;
    showToast(message);
  } finally {
    busy.value = false;
  }
}

async function applyTime(): Promise<void> {
  const node = activeNode.value;
  if (!node) return;
  busy.value = true;
  try {
    await updateNode(tripId.value, node.id, {
      startTime: timeDraft.start,
      durationMinutes: timeDraft.duration,
    });
    timeSheet.value = false;
    await load();
    showToast('已调整');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

/** 导出：提交任务 → 轮询 → 拿到 exportId 后跳转下载 */
async function doExport(): Promise<void> {
  exporting.value = true;
  try {
    const accepted = await requestExport(tripId.value);
    let exportId: number | null = null;

    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const task = await fetchTask(accepted.taskId);
      if (task.status === 'succeeded') {
        const result = task.result as { exportId?: number } | undefined;
        exportId = result?.exportId ?? null;
        break;
      }
      if (task.status === 'failed') {
        throw new Error(task.error?.message ?? '导出失败');
      }
    }

    if (!exportId) throw new Error('导出超时，请稍后重试');
    window.open(exportDownloadUrl(exportId), '_blank');
    showToast('PDF 已生成');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    exporting.value = false;
  }
}

async function loadTips(): Promise<void> {
  try {
    tips.value = await fetchTripTips(tripId.value);
  } catch {
    tips.value = [];
  }
}

async function closeTip(tipId: number): Promise<void> {
  try {
    await dismissTripTip(tripId.value, tipId);
    tips.value = tips.value.filter((item) => item.id !== tipId);
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function loadMembers(): Promise<void> {
  try {
    members.value = await fetchMembers(tripId.value);
  } catch {
    members.value = [];
  }
}

async function openCollab(): Promise<void> {
  collabSheet.value = true;
  await loadMembers();
  try {
    invitation.value = await fetchInvitation(tripId.value);
  } catch {
    invitation.value = null;
  }
}

async function resetCode(): Promise<void> {
  busy.value = true;
  try {
    invitation.value = await createInvitation(tripId.value);
    showToast('邀请码已生成');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

async function copyCode(): Promise<void> {
  if (!invitation.value) return;
  try {
    await navigator.clipboard.writeText(invitation.value.code);
    showToast('已复制');
  } catch {
    showToast(invitation.value.code);
  }
}

async function onRemove(member: TripMemberInfo): Promise<void> {
  try {
    await showConfirmDialog({ title: '移除该成员？', message: member.nickname });
  } catch {
    return;
  }
  try {
    await removeMember(tripId.value, member.userId);
    await loadMembers();
    showToast('已移除');
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function onTransfer(member: TripMemberInfo): Promise<void> {
  try {
    await showConfirmDialog({
      title: '转交行程给 TA？',
      message: `转交后「${member.nickname}」成为创建者，你变为普通成员。`,
    });
  } catch {
    return;
  }
  try {
    await transferOwner(tripId.value, member.userId);
    await loadMembers();
    await load();
    collabSheet.value = false;
    showToast('已转交');
  } catch (err) {
    showToast((err as Error).message);
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('zh-CN');
}

async function openChanges(): Promise<void> {
  changesSheet.value = true;
  try {
    changes.value = await fetchChanges(tripId.value);
  } catch (err) {
    showToast((err as Error).message);
  }
}

onMounted(async () => {
  await load();
  await loadMembers();
  await loadTips();
});
</script>

<style scoped>
.export {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
}

.export__title {
  margin: 0 0 2px;
  font-weight: 600;
}
.tips .tip {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-3);
  padding: var(--zl-space-2) 0;
  border-top: 1px solid var(--zl-border);
}

.tip__body {
  flex: 1;
}

.tip__title {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.tip__close {
  border: none;
  background: none;
  color: var(--zl-text-3);
  font-size: 18px;
  line-height: 1;
  padding: 0 4px;
}
.members {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-2);
}

.member {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
  background: #f1f5f9;
  padding: 2px 10px;
  border-radius: var(--zl-radius-full);
}

.member em {
  margin-left: 4px;
  font-style: normal;
  font-size: 10px;
  color: var(--zl-color-primary);
}

.invite {
  text-align: center;
  margin-bottom: var(--zl-space-3);
}

.invite__code {
  margin: 0 0 var(--zl-space-1);
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 6px;
  color: var(--zl-color-primary);
}

.invite__actions {
  display: flex;
  justify-content: center;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}

.member-list {
  margin-top: var(--zl-space-3);
  border-top: 1px solid var(--zl-border);
}

.member-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--zl-space-2) 0;
  font-size: var(--zl-font-sm);
  border-bottom: 1px solid var(--zl-border);
}

.member-row em {
  margin-left: 4px;
  font-style: normal;
  font-size: 10px;
  color: var(--zl-color-primary);
}

.member-actions {
  display: flex;
  gap: var(--zl-space-3);
}

.link--danger {
  color: var(--zl-color-danger);
}
.detail {
  padding-bottom: calc(var(--zl-tabbar-height) + var(--zl-space-6));
}

.back {
  display: inline-block;
  margin-bottom: var(--zl-space-2);
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.head {
  margin: var(--zl-space-2) 0 var(--zl-space-4);
}

.head__title {
  margin: 0 0 var(--zl-space-1);
  font-size: var(--zl-font-xl);
}

.head__tags {
  display: flex;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-2);
}

.tag {
  font-size: var(--zl-font-xs);
  color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  padding: 2px 8px;
  border-radius: var(--zl-radius-full);
}

.tag--muted {
  color: var(--zl-text-3);
  background: #f1f5f9;
}

.save {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  border-color: #ccfbf1;
  background: var(--zl-color-primary-bg);
}

.save__title {
  margin: 0;
  font-weight: 600;
}

.sec__title {
  margin: 0 0 var(--zl-space-3);
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.link {
  border: none;
  background: none;
  color: var(--zl-color-primary);
  font-size: var(--zl-font-sm);
  padding: 0;
}

.bar {
  height: 8px;
  border-radius: var(--zl-radius-full);
  background: #e2e8f0;
  overflow: hidden;
  margin-bottom: var(--zl-space-2);
}

.bar__fill {
  height: 100%;
  background: linear-gradient(90deg, var(--zl-color-primary), var(--zl-color-primary-light));
}

.bar__fill--over {
  background: linear-gradient(90deg, #dc2626, #f97316);
}

.warn {
  margin: var(--zl-space-1) 0 0;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-xs);
}

.report {
  margin: 0;
  padding: 0;
  list-style: none;
}

.report__item {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  padding: var(--zl-space-1) 0;
  font-size: var(--zl-font-sm);
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--zl-color-success);
  flex: none;
}

.dot--warn {
  background: var(--zl-color-warning);
}

.report__name {
  min-width: 72px;
  color: var(--zl-text-1);
}

.report__text {
  color: var(--zl-text-3);
  font-size: var(--zl-font-xs);
}

.downgrades {
  margin-top: var(--zl-space-2);
  padding-top: var(--zl-space-2);
  border-top: 1px dashed var(--zl-border);
}

.downgrade {
  margin: 2px 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-color-warning);
}

.day {
  margin-top: var(--zl-space-4);
}

.day__head {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  margin-bottom: var(--zl-space-2);
}

.day__index {
  font-weight: 600;
  color: var(--zl-color-primary);
}

.day__date {
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
}

.day__city {
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.day__cost {
  margin-left: auto;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.nodes {
  border-left: 2px solid var(--zl-border);
  margin-left: 6px;
  padding-left: var(--zl-space-4);
}

.node {
  position: relative;
  padding: var(--zl-space-2) 0;
  cursor: pointer;
}

.node:active {
  background: #f8fafc;
}

.node::before {
  content: '';
  position: absolute;
  left: calc(-1 * var(--zl-space-4) - 5px);
  top: 14px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--zl-color-primary);
}

.node__time {
  display: flex;
  gap: var(--zl-space-2);
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.node__end::before {
  content: '→ ';
}

.node__name {
  margin: 2px 0 0;
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.badge {
  margin-left: var(--zl-space-1);
  font-size: 10px;
  font-weight: 400;
  color: var(--zl-color-warning);
  background: #fffbeb;
  padding: 1px 6px;
  border-radius: var(--zl-radius-full);
}

.node__reason {
  margin: 2px 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.foot {
  margin-top: var(--zl-space-5);
  text-align: center;
}

.sheet {
  padding: var(--zl-space-5);
}

.sheet__title {
  margin: 0 0 var(--zl-space-4);
  font-weight: 600;
  text-align: center;
}

.candidate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  padding: var(--zl-space-3) 0;
  border-bottom: 1px solid var(--zl-border);
}

.candidate__name {
  margin: 0 0 2px;
  font-weight: 600;
}

.delta {
  color: var(--zl-color-success);
  font-size: var(--zl-font-sm);
}

.delta--up {
  color: var(--zl-color-danger);
}

.time-row {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-4);
}

.time-input {
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-sm);
  padding: 8px 10px;
  font-size: var(--zl-font-sm);
  width: 100%;
}

.change {
  padding: var(--zl-space-2) 0;
  border-bottom: 1px solid var(--zl-border);
}

.change__type {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.change__detail {
  margin: 2px 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-2);
}

.err {
  margin: 0 0 var(--zl-space-3);
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}
</style>
