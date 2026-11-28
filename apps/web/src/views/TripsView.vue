<template>
  <div class="zl-page">
    <div class="zl-row head">
      <h1 class="zl-title">我的行程</h1>
      <div class="head__actions">
        <van-button size="mini" plain type="primary" @click="joinSheet = true">加入</van-button>
        <van-button size="mini" type="primary" to="/plan">新建</van-button>
      </div>
    </div>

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
      <router-link v-for="trip in trips" :key="trip.id" :to="`/trips/${trip.id}`" class="zl-card trip">
        <div class="zl-row">
          <p class="trip__title">{{ trip.title }}</p>
          <span class="trip__status">{{ statusText(trip.status) }}</span>
        </div>
        <p class="zl-muted">{{ trip.startDate }} ~ {{ trip.endDate }} · {{ trip.dayCount }} 天 · {{ trip.cities }}</p>
        <div class="budget">
          <span>已安排 ¥{{ trip.spentAmount }}</span>
          <span class="zl-muted">预算 ¥{{ trip.budgetAmount }}</span>
        </div>
      </router-link>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { InvitationPreview, TripListEntry } from '@zhilv/contracts';
import { showToast } from 'vant';
import { acceptInvitation, fetchTrips, previewInvitation } from '@/api/http';

const trips = ref<TripListEntry[]>([]);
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

onMounted(load);
</script>

<style scoped>
.head__actions {
  display: flex;
  gap: var(--zl-space-2);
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
.head {
  margin-bottom: var(--zl-space-3);
}

.empty {
  display: flex;
  flex-direction: column;
  gap: var(--zl-space-3);
  align-items: flex-start;
}

.trip {
  display: block;
}

.trip__title {
  margin: 0;
  font-weight: 600;
}

.trip__status {
  font-size: var(--zl-font-xs);
  color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  padding: 2px 8px;
  border-radius: var(--zl-radius-full);
}

.budget {
  display: flex;
  justify-content: space-between;
  margin-top: var(--zl-space-2);
  font-size: var(--zl-font-sm);
}

.err {
  margin: 0 0 var(--zl-space-3);
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}
</style>
