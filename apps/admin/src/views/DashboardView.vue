<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">数据看板</h2>
        <p class="page__desc">方案采用链路、输入方式分布与内容健康度。</p>
      </div>
      <div class="page__actions">
        <el-radio-group v-model="days" size="small" @change="load">
          <el-radio-button :value="7">近 7 天</el-radio-button>
          <el-radio-button :value="14">近 14 天</el-radio-button>
          <el-radio-button :value="30">近 30 天</el-radio-button>
        </el-radio-group>
        <el-tag :type="health === 'ok' ? 'success' : 'danger'" effect="plain" size="small">
          {{ health === 'ok' ? '服务正常' : '服务异常' }}
        </el-tag>
      </div>
    </header>

    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="mb" />

    <div class="cards" v-loading="loading">
      <div v-for="card in cards" :key="card.label" class="card">
        <p class="card__label">{{ card.label }}</p>
        <p class="card__value">{{ card.value }}</p>
        <p class="card__hint">{{ card.hint }}</p>
      </div>
    </div>

    <div class="grid">
      <el-card shadow="never" class="panel">
        <template #header><span class="panel__title">方案转化漏斗</span></template>
        <div class="funnel">
          <div v-for="step in funnelSteps" :key="step.label" class="funnel__row">
            <span class="funnel__label">{{ step.label }}</span>
            <div class="funnel__bar">
              <div class="funnel__fill" :style="{ width: step.width + '%' }" :class="step.cls" />
            </div>
            <span class="funnel__value">{{ step.value }}{{ step.rate !== null ? `（${step.rate}%）` : '' }}</span>
          </div>
        </div>
        <p class="panel__hint">保存指「草稿转正式行程」。</p>
      </el-card>

      <el-card shadow="never" class="panel">
        <template #header><span class="panel__title">输入方式分布</span></template>
        <div v-if="sources.length === 0" class="empty">暂无数据</div>
        <div v-for="item in sources" :key="item.source" class="funnel__row">
          <span class="funnel__label">{{ sourceText(item.source) }}</span>
          <div class="funnel__bar">
            <div class="funnel__fill" :style="{ width: sourceWidth(item.count) + '%' }" />
          </div>
          <span class="funnel__value">{{ item.count }}</span>
        </div>
      </el-card>

      <el-card shadow="never" class="panel panel--wide">
        <template #header><span class="panel__title">近 {{ days }} 天生成与保存</span></template>
        <div class="trend">
          <div v-for="day in trend" :key="day.date" class="trend__col">
            <div class="trend__bars">
              <div class="trend__bar trend__bar--gen" :style="{ height: barHeight(day.generated) }" :title="`生成 ${day.generated}`" />
              <div class="trend__bar trend__bar--saved" :style="{ height: barHeight(day.saved) }" :title="`保存 ${day.saved}`" />
            </div>
            <span class="trend__date">{{ day.date.slice(5) }}</span>
          </div>
        </div>
        <div class="legend">
          <span><i class="dot dot--gen" />生成</span>
          <span><i class="dot dot--saved" />保存</span>
        </div>
      </el-card>

      <el-card shadow="never" class="panel panel--wide">
        <template #header><span class="panel__title">内容健康度</span></template>
        <div class="health">
          <div class="health__item">
            <span class="health__label">内容总数</span>
            <span class="health__value">{{ content.total }}</span>
          </div>
          <div class="health__item">
            <span class="health__label">已上架</span>
            <span class="health__value">{{ content.visible }}</span>
          </div>
          <div class="health__item">
            <span class="health__label">缺封面</span>
            <span class="health__value" :class="{ 'is-warn': content.missingCover > 0 }">{{ content.missingCover }}</span>
          </div>
          <div class="health__item">
            <span class="health__label">缺营业时间</span>
            <span class="health__value" :class="{ 'is-warn': content.missingOpenHours > 0 }">{{ content.missingOpenHours }}</span>
          </div>
          <div class="health__item">
            <span class="health__label">已校准字段</span>
            <span class="health__value">{{ content.calibratedFields }}</span>
          </div>
          <div class="health__item">
            <span class="health__label">待处理项</span>
            <span class="health__value" :class="{ 'is-warn': content.openIssues > 0 }">{{ content.openIssues }}</span>
          </div>
        </div>
        <p class="panel__hint">
          最近同步：{{ content.lastSyncAt ? new Date(content.lastSyncAt).toLocaleString('zh-CN') : '尚未同步' }}
          <template v-if="content.lastSyncStatus">（{{ content.lastSyncStatus }}）</template>
        </p>
      </el-card>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { DashboardMetrics } from '@zhilv/contracts';
import { fetchHealth, type HealthPayload } from '@/api/http';
import { fetchDashboard } from '@/api/admin';

const days = ref(7);
const loading = ref(false);
const error = ref('');
const health = ref<'ok' | 'down'>('ok');
const healthPayload = ref<HealthPayload | null>(null);
const data = ref<DashboardMetrics | null>(null);

const cards = computed(() => {
  const overview = data.value?.overview;
  const funnel = data.value?.funnel;
  return [
    { label: '游客账号', value: String(overview?.users ?? '--'), hint: '累计注册' },
    { label: '行程总数', value: String(overview?.trips ?? '--'), hint: '不含已删除' },
    { label: '保存率', value: `${funnel?.saveRate ?? '--'}%`, hint: '保存 / 生成' },
  ];
});

const funnelSteps = computed(() => {
  const funnel = data.value?.funnel;
  const max = Math.max(1, funnel?.generated ?? 1);
  return [
    { label: '生成', value: funnel?.generated ?? 0, width: 100, rate: null as number | null, cls: 'funnel__fill--gen' },
    {
      label: '保存',
      value: funnel?.saved ?? 0,
      width: Math.round(((funnel?.saved ?? 0) / max) * 100),
      rate: funnel?.saveRate ?? 0,
      cls: 'funnel__fill--saved',
    },

  ];
});

const sources = computed(() => data.value?.sources ?? []);
const trend = computed(() => data.value?.trend ?? []);
const content = computed(
  () =>
    data.value?.content ?? {
      total: 0,
      visible: 0,
      missingCover: 0,
      missingOpenHours: 0,
      calibratedFields: 0,
      openIssues: 0,
      lastSyncAt: null,
      lastSyncStatus: null,
    },
);

function sourceText(source: string): string {
  const map: Record<string, string> = { form: '表单', chat: '对话', import: '攻略导入' };
  return map[source] ?? source;
}

function sourceWidth(count: number): number {
  const max = Math.max(1, ...sources.value.map((item) => item.count));
  return Math.round((count / max) * 100);
}

function barHeight(value: number): string {
  const max = Math.max(1, ...trend.value.map((day) => Math.max(day.generated, day.saved)));
  return `${Math.max(2, Math.round((value / max) * 100))}%`;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await fetchDashboard(days.value);
  } catch (err) {
    error.value = (err as Error).message;
    ElMessage.warning('看板数据加载失败');
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  try {
    healthPayload.value = await fetchHealth();
    health.value = healthPayload.value.status === 'ok' ? 'ok' : 'down';
  } catch {
    health.value = 'down';
  }
  await load();
});
</script>

<style scoped>
.page__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.page__title {
  margin: 0 0 4px;
  font-size: 18px;
}

.page__desc {
  margin: 0;
  color: var(--zl-text-3);
  font-size: 12px;
}

.page__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mb {
  margin-bottom: 12px;
}

.cards {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 12px;
}

.card {
  background: #fff;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-md);
  padding: 14px 16px;
}

.card__label {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--zl-text-3);
}

.card__value {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
}

.card__hint {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--zl-text-3);
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.panel--wide {
  grid-column: span 2;
}

.panel__title {
  font-size: 14px;
  font-weight: 600;
}

.panel__hint {
  margin: 10px 0 0;
  font-size: 11px;
  color: var(--zl-text-3);
}

.funnel__row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.funnel__label {
  width: 62px;
  flex: none;
  font-size: 12px;
  color: var(--zl-text-2);
  white-space: nowrap;
}

.funnel__bar {
  flex: 1;
  height: 10px;
  background: #f1f5f9;
  border-radius: 6px;
  overflow: hidden;
}

.funnel__fill {
  height: 100%;
  border-radius: 6px;
  background: var(--zl-color-primary);
}

.funnel__fill--saved {
  background: #38bdf8;
}


.funnel__value {
  width: 92px;
  text-align: right;
  font-size: 12px;
  color: var(--zl-text-2);
}

.trend {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 120px;
  padding-top: 8px;
}

.trend__col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;
}

.trend__bars {
  flex: 1;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  width: 100%;
  justify-content: center;
}

.trend__bar {
  width: 8px;
  border-radius: 3px 3px 0 0;
}

.trend__bar--gen {
  background: var(--zl-color-primary);
}

.trend__bar--saved {
  background: #38bdf8;
}

.trend__date {
  margin-top: 4px;
  font-size: 10px;
  color: var(--zl-text-3);
}

.legend {
  display: flex;
  gap: 14px;
  margin-top: 8px;
  font-size: 11px;
  color: var(--zl-text-3);
}

.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  margin-right: 4px;
}

.dot--gen {
  background: var(--zl-color-primary);
}

.dot--saved {
  background: #38bdf8;
}

.health {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
}

.health__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.health__label {
  font-size: 11px;
  color: var(--zl-text-3);
}

.health__value {
  font-size: 18px;
  font-weight: 600;
}

.health__value.is-warn {
  color: var(--zl-color-warning);
}

.empty {
  color: var(--zl-text-3);
  font-size: 12px;
}
</style>
