<template>
  <div class="zl-page">
    <header class="appbar">
      <button class="appbar__icon" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <div>
        <p class="appbar__title">智能规划</p>
        <p class="appbar__sub">条件越具体，方案越可用</p>
      </div>
    </header>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :row="3" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <template v-else>
      <!-- 换一种方式 -->
      <router-link to="/plan/chat" class="form-alt">
        <van-icon name="fire-o" size="14" />
        <span>不想逐项填？直接说一句，我来解析</span>
        <van-icon name="arrow" size="12" />
      </router-link>

      <!-- 目的地 -->
      <section class="zl-card">
        <div class="block-head">
          <p class="block-title">目的地<span class="block-hint"> · 可多城</span></p>
          <span class="block-tag">已选 {{ draft.destinations.length }} 城</span>
        </div>
        <div class="chips">
          <span
            v-for="city in options?.destinations ?? []"
            :key="city.id"
            :class="['chip', draft.destinations.includes(city.name) ? 'chip--on' : '']"
            @click="toggleDestination(city.name)"
          >
            {{ city.name }}
          </span>
        </div>
        <div class="hint-row">
          <van-icon name="info-o" size="12" />
          <span>多城行程会按天分配城市段，城际之间给出交通方式与耗时建议。</span>
        </div>
        <p v-if="errors.destinations" class="err">{{ errors.destinations }}</p>
      </section>

      <!-- 日期 -->
      <section class="zl-card">
        <div class="block-head">
          <p class="block-title">日期与天数</p>
          <span class="block-tag">共 {{ dayCount }} 天</span>
        </div>
        <div class="dates">
          <label class="date">
            <span class="date__label">出发</span>
            <input v-model="draft.startDate" type="date" class="date__input" />
          </label>
          <label class="date">
            <span class="date__label">返回</span>
            <input v-model="draft.endDate" type="date" class="date__input" :min="draft.startDate" />
          </label>
        </div>
        <p class="tiny">最远可排 {{ limits.maxDays }} 天</p>
        <p v-if="errors.date" class="err">{{ errors.date }}</p>
      </section>

      <!-- 同行人 -->
      <section class="zl-card">
        <div class="block-head">
          <p class="block-title">同行人</p>
          <span class="block-tag">影响步行强度与推荐</span>
        </div>
        <van-cell title="成人" label="12 岁以上">
          <template #right-icon><van-stepper v-model="draft.travelers.adults" :min="1" :max="limits.maxTravelers" /></template>
        </van-cell>
        <van-cell title="儿童" label="3–12 岁，含亲子适配">
          <template #right-icon><van-stepper v-model="draft.travelers.children" :min="0" :max="limits.maxTravelers" /></template>
        </van-cell>
        <van-cell title="老人" label="65 岁以上，降低步行强度">
          <template #right-icon><van-stepper v-model="draft.travelers.elders" :min="0" :max="limits.maxTravelers" /></template>
        </van-cell>
        <p class="tiny">共 {{ travelerCount }} 人</p>
        <p v-if="errors.travelers" class="err">{{ errors.travelers }}</p>
      </section>

      <!-- 预算 -->
      <section class="zl-card">
        <div class="block-head">
          <p class="block-title">预算</p>
          <span class="block-tag">硬约束</span>
        </div>
        <van-field
          v-model="draft.budgetAmount"
          type="number"
          label="总预算"
          placeholder="例如 3600"
          :border="false"
        >
          <template #right-icon><span class="unit">元</span></template>
        </van-field>
        <p class="tiny">排不下时按 住宿 → 景点 → 餐标 顺序降档</p>
        <p v-if="errors.budget" class="err">{{ errors.budget }}</p>
      </section>

      <!-- 偏好 -->
      <section class="zl-card">
        <h2 class="sec__title">偏好</h2>
        <div v-for="group in tagGroups" :key="group.key" class="pref-group">
          <p class="pref-group__label">{{ group.label }}</p>
          <div class="chips">
            <span
              v-for="tag in group.options"
              :key="tag.id"
              :class="['chip', isTagOn(group.key, tag.name) ? 'chip--on' : '']"
              @click="toggleTag(group.key, tag.name)"
            >
              {{ tag.name }}
            </span>
          </div>
        </div>
      </section>

      <van-button block type="primary" :loading="generating" @click="submit">生成方案</van-button>
    </template>

    <!-- 生成中：分阶段反馈 -->
    <van-overlay :show="generating" :z-index="2000">
      <div class="generating">
        <van-loading size="36" vertical>{{ stageText }}</van-loading>
      </div>
    </van-overlay>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { showToast } from 'vant';
import type { PlanOptions } from '@zhilv/contracts';
import { fetchPlanOptions, fetchPreferences, fetchTask, generateTrip } from '@/api/http';
import { useSessionStore } from '@/stores/session';

const DRAFT_KEY = 'zhilv.plan.draft';
const POLL_INTERVAL_MS = 700;
const POLL_TIMEOUT_MS = 30_000;

const router = useRouter();

function back(): void {
  router.back();
}
const session = useSessionStore();

const options = ref<PlanOptions | null>(null);
const loading = ref(true);
const error = ref('');
const generating = ref(false);
const stageText = ref('正在生成方案…');

const limits = computed(
  () => options.value?.limits ?? { maxDays: 15, maxDestinations: 5, maxBudget: '100000.00', maxTravelers: 20 },
);

const draft = reactive({
  destinations: [] as string[],
  startDate: '',
  endDate: '',
  travelers: { adults: 2, children: 0, elders: 0, relation: 'family' as string },
  budgetAmount: '',
  prefTags: { crowd: [] as string[], interest: [] as string[], pace: [] as string[], budget: [] as string[] },
  mustVisit: [] as number[],
});

const errors = reactive<Record<string, string>>({});

const tagGroups = computed(() => [
  { key: 'crowd' as const, label: '同行人群', options: options.value?.tags.crowd ?? [] },
  { key: 'interest' as const, label: '兴趣', options: options.value?.tags.interest ?? [] },
  { key: 'pace' as const, label: '节奏', options: options.value?.tags.pace ?? [] },
  { key: 'budget' as const, label: '预算倾向', options: options.value?.tags.budget ?? [] },
]);

const travelerCount = computed(
  () => draft.travelers.adults + draft.travelers.children + draft.travelers.elders,
);

const dayCount = computed(() => {
  if (!draft.startDate || !draft.endDate) return 0;
  const start = new Date(draft.startDate);
  const end = new Date(draft.endDate);
  const diff = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return diff >= 0 ? diff + 1 : 0;
});

function isTagOn(key: 'crowd' | 'interest' | 'pace' | 'budget', name: string): boolean {
  return draft.prefTags[key].includes(name);
}

function toggleTag(key: 'crowd' | 'interest' | 'pace' | 'budget', name: string): void {
  const list = draft.prefTags[key];
  const index = list.indexOf(name);
  if (index >= 0) list.splice(index, 1);
  else list.push(name);
}

function toggleDestination(name: string): void {
  const index = draft.destinations.indexOf(name);
  if (index >= 0) {
    draft.destinations.splice(index, 1);
    return;
  }
  if (draft.destinations.length >= limits.value.maxDestinations) {
    showToast(`最多选择 ${limits.value.maxDestinations} 个城市`);
    return;
  }
  draft.destinations.push(name);
}

function validate(): boolean {
  Object.keys(errors).forEach((key) => delete errors[key]);

  if (draft.destinations.length === 0) errors.destinations = '至少选择一个城市';
  if (!draft.startDate || !draft.endDate) errors.date = '请选择出发与返回日期';
  else if (dayCount.value <= 0) errors.date = '返回日期不能早于出发日期';
  else if (dayCount.value > limits.value.maxDays) errors.date = `单次最多 ${limits.value.maxDays} 天`;

  if (draft.travelers.adults < 1) errors.travelers = '至少一名成人';
  else if (travelerCount.value > limits.value.maxTravelers) {
    errors.travelers = `同行人最多 ${limits.value.maxTravelers} 人`;
  }

  const budget = Number(draft.budgetAmount);
  if (!draft.budgetAmount || Number.isNaN(budget) || budget <= 0) errors.budget = '请填写有效预算';
  else if (budget > Number(limits.value.maxBudget)) errors.budget = '预算超出上限';

  return Object.keys(errors).length === 0;
}

function persist(): void {
  localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
}

function restoreDraft(): boolean {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return false;
  try {
    const saved = JSON.parse(raw) as typeof draft;
    Object.assign(draft, {
      destinations: saved.destinations ?? [],
      startDate: saved.startDate ?? '',
      endDate: saved.endDate ?? '',
      travelers: saved.travelers ?? draft.travelers,
      budgetAmount: saved.budgetAmount ?? '',
      prefTags: saved.prefTags ?? draft.prefTags,
      mustVisit: saved.mustVisit ?? [],
    });
    return true;
  } catch {
    return false;
  }
}

function toCondition() {
  return {
    destinations: [...draft.destinations],
    startDate: draft.startDate,
    dayCount: dayCount.value,
    travelers: { ...draft.travelers },
    budgetAmount: Number(draft.budgetAmount).toFixed(2),
    budgetEstimated: false,
    prefs: { ...draft.prefTags },
    mustVisit: draft.mustVisit ?? [],
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 轮询任务直到完成（04 §1.6 的异步任务约定） */
async function waitForTask(taskId: number): Promise<number> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const task = await fetchTask(taskId);
    if (task.status === 'succeeded') {
      const result = task.result as { tripId?: number } | undefined;
      if (!result?.tripId) throw new Error('任务结果缺少行程编号');
      return result.tripId;
    }
    if (task.status === 'failed') {
      throw new Error(task.error?.message ?? '生成失败');
    }
    stageText.value =
      task.stage === 'planning' ? '正在排布每天的行程…' : '排队中，马上开始…';
  }
  throw new Error('生成超时，请稍后重试');
}

async function submit(): Promise<void> {
  if (!validate()) {
    showToast(Object.values(errors)[0]);
    return;
  }

  generating.value = true;
  stageText.value = '正在生成方案…';
  persist();
  try {
    const accepted = await generateTrip(toCondition());
    const tripId = await waitForTask(accepted.taskId);
    await router.replace(`/trips/${tripId}`);
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    generating.value = false;
  }
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const opts = await fetchPlanOptions();
    options.value = opts;

    const hasDraft = restoreDraft();
    if (!hasDraft) {
      const tomorrow = new Date(Date.now() + 86_400_000);
      const end = new Date(Date.now() + 3 * 86_400_000);
      draft.startDate = tomorrow.toISOString().slice(0, 10);
      draft.endDate = end.toISOString().slice(0, 10);
      const first = opts.destinations[0];
      draft.destinations = first ? [first.name] : [];
    }

    // 登录用户带入偏好模板（M02）；已有草稿时不覆盖用户选择
    if (session.isLoggedIn && !hasDraft) {
      try {
        const prefs = await fetchPreferences();
        draft.travelers = {
          ...prefs.travelerTemplate,
          relation: prefs.travelerTemplate.relation ?? 'family',
        };
        draft.prefTags = { ...prefs.prefTags };
      } catch {
        // 偏好拉取失败不阻塞表单
      }
    }
  } catch (err) {
    error.value = `表单选项加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await session.restore();
  await load();
});
</script>

<style scoped>
.appbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 0 14px;
}

.appbar__icon {
  width: 34px;
  height: 34px;
  flex: none;
  border: none;
  background: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--zl-text-2);
}

.appbar__title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.appbar__sub {
  margin: 1px 0 0;
  font-size: 11.5px;
  color: var(--zl-text-3);
}

.form-alt {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 12px;
  padding: 11px 13px;
  border-radius: 13px;
  background: var(--zl-color-primary-bg);
  border: 1px solid rgba(15, 118, 110, 0.16);
  color: var(--zl-color-primary);
  font-size: 12.5px;
  font-weight: 500;
}

.form-alt span {
  flex: 1;
}

.block-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}

.block-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.block-hint {
  font-size: 11px;
  font-weight: 400;
  color: var(--zl-text-3);
}

.block-tag {
  font-size: 11px;
  color: var(--zl-color-primary);
}

.hint-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px dashed var(--zl-border);
  font-size: 11px;
  color: var(--zl-text-3);
  line-height: 1.6;
}

.tiny {
  margin: 0;
  font-size: 10.5px;
  color: var(--zl-text-3);
}
.entries {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-3);
}

.entry {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--zl-space-3);
  border-radius: var(--zl-radius-lg);
  background: var(--zl-color-primary-bg);
  border: 1px solid #ccfbf1;
}

.entry__name {
  font-weight: 600;
  color: var(--zl-color-primary);
  font-size: var(--zl-font-sm);
}

.entry__hint {
  color: var(--zl-text-3);
  font-size: var(--zl-font-xs);
}
.sec__title {
  margin: 0;
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-2);
  margin-top: var(--zl-space-3);
}

.chip {
  padding: 6px 14px;
  border-radius: var(--zl-radius-full);
  border: 1px solid var(--zl-border);
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
}

.chip--on {
  border-color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-weight: 600;
}

.dates {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--zl-space-3);
  margin-top: var(--zl-space-3);
}

.date {
  display: flex;
  flex-direction: column;
  gap: var(--zl-space-1);
}

.date__label {
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.date__input {
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-sm);
  padding: 8px 10px;
  font-size: var(--zl-font-sm);
  color: var(--zl-text-1);
  background: #fff;
}

.unit {
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.pref-group + .pref-group {
  margin-top: var(--zl-space-3);
}

.pref-group__label {
  margin: var(--zl-space-3) 0 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-text-3);
}

.err {
  margin: var(--zl-space-2) 0 0;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-xs);
}

.generating {
  height: 100%;
  display: grid;
  place-items: center;
  color: #fff;
}
</style>
