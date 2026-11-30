<template>
  <div class="zl-page">
    <header class="appbar">
      <h1 class="appbar__title">我的行程</h1>
      <div class="appbar__right">
        <button v-if="trips.length > 0" class="appbar__text" @click="managing = !managing">
          {{ managing ? '完成' : '管理' }}
        </button>
        <button v-else class="appbar__icon" aria-label="输入邀请码加入" @click="joinSheet = true">
          <van-icon name="friends-o" size="18" />
        </button>
        <button v-if="!managing" class="appbar__icon" aria-label="新建方案" @click="goPlan">
          <van-icon name="plus" size="18" />
        </button>
      </div>
    </header>

    <van-popup v-model:show="joinSheet" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">输入邀请码加入</p>
        <input v-model="joinCode" class="code-input" maxlength="8" placeholder="例如 K78BHD" />
        <p v-if="preview" class="preview">
          <template v-if="preview.valid">
            邀请人 {{ preview.creatorNickname }}，当前 {{ preview.memberCount }}/{{ preview.maxMembers }} 人
          </template>
          <template v-else>邀请码不可用：{{ reasonText(preview.reason) }}</template>
        </p>
        <div class="join-actions">
          <van-button size="small" plain :loading="checking" :disabled="!joinCode.trim()" @click="check">
            校验
          </van-button>
          <van-button
            size="small"
            type="primary"
            :loading="joining"
            :disabled="!preview || !preview.valid"
            @click="join"
          >
            加入行程
          </van-button>
        </div>
      </div>
    </van-popup>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="3" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <section v-else-if="trips.length === 0" class="zl-card empty">
      <p class="zl-muted">还没有行程，先做一个方案吧。</p>
      <van-button size="small" type="primary" to="/plan">开始规划</van-button>
    </section>

    <template v-else>
      <div class="seg">
        <button
          v-for="tab in segments"
          :key="tab.value"
          :class="['seg__item', segment === tab.value ? 'is-on' : '']"
          @click="segment = tab.value"
        >
          {{ tab.label }}
        </button>
      </div>

      <div v-if="filtered.length === 0" class="zl-card empty">
        <p class="zl-muted">{{ segment === 'ongoing' ? '没有进行中的行程。' : '还没有已结束的行程。' }}</p>
        <van-button size="small" type="primary" @click="goPlan">开始规划</van-button>
      </div>

      <div v-else class="zl-list">
        <van-swipe-cell v-for="trip in filtered" :key="trip.id" class="trip-swipe">
          <div class="trip-row">
          <router-link
            :to="managing ? '/trips' : `/trips/${trip.id}`"
            :class="['zl-card', 'trip-card', managing ? 'trip-card--managing' : '']"
          >
            <span class="trip-thumb">{{ tripEmoji(trip.title) }}</span>
            <div class="grow">
              <p class="trip-title">{{ trip.title }}</p>
              <div class="trip-meta">
                <span>{{ formatRange(trip) }}</span>
                <span>·</span>
                <span>{{ trip.dayCount }} 天</span>
              </div>
              <div class="trip-badges">
                <span :class="['badge', trip.status === 'confirmed' ? 'badge--ok' : 'badge--neutral']">
                  {{ statusText(trip.status) }}
                </span>
                <span class="badge badge--neutral">已用 ¥{{ money(trip.spentAmount) }}</span>
              </div>
            </div>
            <van-icon v-if="!managing" name="arrow" size="14" class="chev" />
          </router-link>

          <button v-if="managing" class="manage-del" @click.prevent.stop="removeTrip(trip)">
            <van-icon name="delete-o" size="15" />
            删除
          </button>
          </div>

          <template #right>
            <button class="swipe-del" @click="removeTrip(trip)">删除</button>
          </template>
        </van-swipe-cell>
      </div>

      <!-- 最近删除：30 天内可恢复 -->
      <section v-if="deleted.length > 0" class="deleted">
        <p class="deleted__title">
          <van-icon name="delete-o" size="14" />
          最近删除
        </p>
        <div v-for="item in deleted" :key="item.id" class="zl-card deleted__item">
          <div class="grow">
            <p class="trip-title">{{ item.title }}</p>
            <p class="tiny">
              {{ item.startDate }} · {{ item.dayCount }} 天 · {{ item.daysLeft }} 天后彻底清除
            </p>
          </div>
          <van-button
            size="small"
            plain
            type="primary"
            :loading="restoringId === item.id"
            @click="undoDelete(item)"
          >
            恢复
          </van-button>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { DeletedTripEntry, InvitationPreview, TripListEntry } from '@zhilv/contracts';
import { useRouter } from 'vue-router';
import { showConfirmDialog, showToast } from 'vant';
import { acceptInvitation, deleteTrip, fetchDeletedTrips, fetchTrips, previewInvitation, restoreTrip } from '@/api/http';

const router = useRouter();
const trips = ref<TripListEntry[]>([]);
const segment = ref<'ongoing' | 'ended'>('ongoing');
/** 管理模式：在卡片上直接露出删除按钮，避免只有左滑才能删 */
const managing = ref(false);
/** 最近删除的行程 */
const deleted = ref<DeletedTripEntry[]>([]);
const restoringId = ref<number | null>(null);

const segments = [
  { label: '进行中', value: 'ongoing' as const },
  { label: '已结束', value: 'ended' as const },
];

/** 进行中 = 草稿与已确认；已结束 = 归档 */
const filtered = computed(() =>
  trips.value.filter((trip) =>
    segment.value === 'ongoing'
      ? trip.status === 'draft' || trip.status === 'confirmed'
      : trip.status === 'archived',
  ),
);

function money(value: string): string {
  return Number(value).toFixed(0);
}

function formatRange(trip: TripListEntry): string {
  return `${formatMd(trip.startDate)} - ${formatMd(trip.endDate)}`;
}

function formatMd(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
}

/** 无封面资源，用 emoji 占位（原型同样用 emoji） */
function tripEmoji(title: string): string {
  if (title.includes('苏州')) return '🏯';
  if (title.includes('杭州')) return '🌿';
  if (title.includes('南京')) return '🏛️';
  return '🗺️';
}

function goPlan(): void {
  void router.push('/plan');
}
const loading = ref(true);
const error = ref('');

const joinSheet = ref(false);
const joinCode = ref('');
const preview = ref<InvitationPreview | null>(null);
const checking = ref(false);
const joining = ref(false);

function reasonText(reason: string | null): string {
  const map: Record<string, string> = {
    not_found: '邀请码不存在',
    expired: '邀请码已过期',
    full: '人数已满',
    draft: '行程还未保存为正式行程',
    revoked: '邀请码已被重置',
  };
  return map[reason ?? ''] ?? '邀请码不可用';
}

async function check(): Promise<void> {
  checking.value = true;
  try {
    preview.value = await previewInvitation(joinCode.value.trim().toUpperCase());
  } catch (err) {
    showToast((err as Error).message);
    preview.value = null;
  } finally {
    checking.value = false;
  }
}

async function join(): Promise<void> {
  joining.value = true;
  try {
    const result = await acceptInvitation(joinCode.value.trim().toUpperCase());
    joinSheet.value = false;
    joinCode.value = '';
    preview.value = null;
    showToast(`已加入「${result.trip.title}」`);
    await load();
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    joining.value = false;
  }
}

function statusText(status: string): string {
  const map: Record<string, string> = {
    draft: '草稿',
    confirmed: '已确认',
    archived: '已归档',
    deleted: '已删除',
  };
  return map[status] ?? status;
}

/** 删除行程：后端是软删除，30 天后清理，这里要二次确认 */
async function removeTrip(trip: TripListEntry): Promise<void> {
  try {
    await showConfirmDialog({
      title: '删除这个行程？',
      message: `${trip.title}\n删除后 30 天内可在个人中心联系恢复，之后不可找回。`,
      confirmButtonText: '删除',
      confirmButtonColor: '#dc2626',
    });
  } catch {
    return;
  }

  try {
    await deleteTrip(trip.id);
    trips.value = trips.value.filter((item) => item.id !== trip.id);
    showToast('已删除');
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function loadDeleted(): Promise<void> {
  try {
    deleted.value = await fetchDeletedTrips();
  } catch {
    deleted.value = [];
  }
}

async function undoDelete(item: DeletedTripEntry): Promise<void> {
  restoringId.value = item.id;
  try {
    await restoreTrip(item.id);
    deleted.value = deleted.value.filter((row) => row.id !== item.id);
    await load();
    showToast('已恢复');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    restoringId.value = null;
  }
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    trips.value = await fetchTrips();
  } catch (err) {
    error.value = `行程加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await Promise.all([load(), loadDeleted()]);
});
</script>

<style scoped>
.appbar__text {
  border: none;
  background: none;
  padding: 4px 6px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
  color: var(--zl-color-primary);
}

/* 最近删除 */
.deleted {
  margin-top: var(--zl-space-4);
}

.deleted__title {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 8px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
  color: var(--zl-text-3);
}

.deleted__item {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
  padding: var(--zl-space-3) var(--zl-space-4);
}

.deleted__item + .deleted__item {
  margin-top: 8px;
}
/* 管理模式：卡片与删除按钮并排 */
.trip-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.trip-row .trip-card {
  flex: 1;
  min-width: 0;
}

.manage-del {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* 让出 SqueezeCell 的裁切区，否则右上/右下圆角会被父级 overflow 切掉 */
  margin: 6px 6px 6px 0;
  gap: 4px;
  padding: 8px 12px;
  border: 1px solid rgba(220, 38, 38, 0.28);
  border-radius: var(--zl-radius-md);
  background: #fef2f2;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-xs);
  font-weight: 600;
  flex: none;
}

/* 左滑删除 */
.trip-swipe {
  border-radius: var(--zl-radius-lg);
  overflow: hidden;
}

.swipe-del {
  height: 100%;
  padding: 0 20px;
  border: none;
  background: var(--zl-color-danger);
  color: #fff;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}
.appbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 0 12px;
}

.appbar__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}

.appbar__right {
  display: flex;
  gap: 2px;
}

.appbar__icon {
  width: 34px;
  height: 34px;
  border: none;
  background: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--zl-text-2);
}

/* 分段控件 */
.seg {
  display: grid;
  grid-auto-flow: column;
  gap: 4px;
  padding: 3px;
  margin-bottom: 12px;
  border-radius: 11px;
  background: #eef2f6;
}

.seg__item {
  border: none;
  background: none;
  padding: 7px 4px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--zl-text-3);
}

.seg__item.is-on {
  background: #fff;
  color: var(--zl-text-1);
  box-shadow: var(--zl-shadow-sm);
}

/* 行程卡 */
.trip-card {
  display: flex;
  align-items: center;
  gap: 13px;
}

.trip-thumb {
  width: 58px;
  height: 58px;
  flex: none;
  border-radius: 13px;
  background: linear-gradient(140deg, #dbe6f2, #c7d6e8);
  display: grid;
  place-items: center;
  font-size: 22px;
}

.grow {
  flex: 1;
  min-width: 0;
}

.trip-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.trip-meta {
  display: flex;
  gap: 6px;
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--zl-text-3);
}

.trip-badges {
  display: flex;
  gap: 6px;
  margin-top: 7px;
}

.badge {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
}

.badge--ok {
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.badge--neutral {
  background: #f1f5f9;
  color: var(--zl-text-2);
}

.chev {
  color: var(--zl-text-3);
}

.empty {
  display: flex;
  flex-direction: column;
  gap: var(--zl-space-3);
  align-items: flex-start;
}

.err {
  margin: 0 0 var(--zl-space-3);
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}

.sheet {
  padding: var(--zl-space-5);
}

.sheet__title {
  margin: 0 0 var(--zl-space-4);
  font-weight: 600;
  text-align: center;
}

.code-input {
  width: 100%;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-md);
  padding: 12px;
  font-size: 20px;
  letter-spacing: 4px;
  text-align: center;
  text-transform: uppercase;
  outline: none;
}

.preview {
  margin: var(--zl-space-3) 0 0;
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
  text-align: center;
}

.join-actions {
  display: flex;
  gap: var(--zl-space-3);
  margin-top: var(--zl-space-4);
}

.join-actions .van-button {
  flex: 1;
}
</style>
