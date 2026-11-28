<template>
  <div class="zl-page">
    <header class="hero">
      <p class="hero__greet">{{ greeting }}{{ session.isLoggedIn ? `，${session.nickname}` : '' }}</p>
      <h1 class="hero__title">想去哪儿？</h1>
    </header>

    <!-- 加载中 -->
    <section v-if="loading" class="zl-card">
      <van-skeleton title :row="4" />
    </section>

    <!-- 失败 -->
    <section v-else-if="error" class="zl-card error">
      <p class="error__text">{{ error }}</p>
      <van-button size="small" type="primary" plain @click="load">重试</van-button>
    </section>

    <template v-else>
      <!-- 上次条件：登录且存在时展示，一键复用（M04 落地后直接带入表单） -->
      <section v-if="home?.lastCondition" class="zl-card last">
        <div class="zl-row">
          <p class="last__title">上次的条件</p>
          <van-button size="mini" type="primary" plain @click="goPlan">复用</van-button>
        </div>
        <p class="zl-muted">{{ conditionText }}</p>
      </section>

      <!-- 我的行程 -->
      <section class="block">
        <div class="zl-row block__head">
          <h2 class="zl-title">我的行程</h2>
          <router-link v-if="session.isLoggedIn" to="/trips" class="more">全部</router-link>
        </div>

        <div v-if="!session.isLoggedIn" class="zl-card empty">
          <p class="zl-muted">登录后可看到自己的行程与草稿。</p>
          <van-button size="small" type="primary" to="/login">手机号登录</van-button>
        </div>

        <div v-else-if="home && home.trips.length === 0" class="zl-card empty">
          <p class="zl-muted">还没有行程，先做一个方案吧。</p>
          <van-button size="small" type="primary" to="/plan">开始规划</van-button>
        </div>

        <router-link
          v-for="trip in home?.trips ?? []"
          :key="trip.id"
          :to="`/trips`"
          class="zl-card trip"
        >
          <div class="zl-row">
            <p class="trip__title">{{ trip.title }}</p>
            <span class="trip__status">{{ statusText(trip.status) }}</span>
          </div>
          <p class="zl-muted">{{ trip.startDate }} · {{ trip.dayCount }} 天</p>
          <div class="budget">
            <span>已安排 ¥{{ trip.spentAmount }}</span>
            <span class="zl-muted">预算 ¥{{ trip.budgetAmount }}</span>
          </div>
        </router-link>
      </section>

      <!-- 热门目的地 -->
      <section class="block">
        <div class="zl-row block__head">
          <h2 class="zl-title">热门目的地</h2>
          <span class="zl-muted">长三角</span>
        </div>

        <div v-if="(home?.hotDestinations.length ?? 0) === 0" class="zl-card empty">
          <p class="zl-muted">暂未开通城市。</p>
        </div>

        <div class="grid">
          <div
            v-for="city in home?.hotDestinations ?? []"
            :key="city.id"
            class="city"
            :style="cityCover(city.name)"
            @click="goCity(city.id)"
          >
            <div class="city__body">
              <p class="city__name">{{ city.name }}</p>
              <p class="city__meta">{{ city.poiCount }} 个去处</p>
            </div>
          </div>
        </div>
      </section>

      <!-- 贴士 -->
      <section v-if="(home?.tips.length ?? 0) > 0" class="block">
        <h2 class="zl-title block__head">出行贴士</h2>
        <div v-for="tip in home?.tips ?? []" :key="tip.id" class="zl-card tip">
          <p class="tip__title">{{ tip.title }}</p>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { HomePayload } from '@zhilv/contracts';
import { fetchHome } from '@/api/http';
import { useSessionStore } from '@/stores/session';

const router = useRouter();
const session = useSessionStore();

const home = ref<HomePayload | null>(null);
const loading = ref(true);
const error = ref('');

const greeting = computed(() => {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
});

const conditionText = computed(() => {
  const c = home.value?.lastCondition;
  if (!c) return '';
  const people = (c.travelers?.adults ?? 0) + (c.travelers?.children ?? 0) + (c.travelers?.elders ?? 0);
  return `${c.destinations.join(' · ')} · ${c.dayCount} 天 · ${people} 人 · 预算 ¥${c.budgetAmount}`;
});

/** 无封面时用城市名做渐变色块，避免出现破图 */
function cityCover(name: string): Record<string, string> {
  const palettes = [
    ['#0f766e', '#14b8a6'],
    ['#1d4ed8', '#60a5fa'],
    ['#b45309', '#f59e0b'],
    ['#7c3aed', '#c084fc'],
    ['#be123c', '#fb7185'],
  ];
  const index = name.charCodeAt(0) % palettes.length;
  const [from, to] = palettes[index];
  return { backgroundImage: `linear-gradient(135deg, ${from}, ${to})` };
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

function goPlan(): void {
  void router.push('/plan');
}

function goCity(destinationId: number): void {
  void router.push(`/destinations/${destinationId}`);
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    home.value = await fetchHome();
  } catch (err) {
    error.value = `首页加载失败：${(err as Error).message}`;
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
.hero {
  padding: var(--zl-space-5) var(--zl-space-2) var(--zl-space-4);
}

.hero__greet {
  margin: 0;
  color: var(--zl-text-2);
  font-size: var(--zl-font-sm);
}

.hero__title {
  margin: var(--zl-space-1) 0 0;
  font-size: var(--zl-font-2xl);
  letter-spacing: 1px;
}

.block {
  margin-top: var(--zl-space-5);
}

.block__head {
  margin-bottom: var(--zl-space-2);
}

.more {
  color: var(--zl-color-primary);
  font-size: var(--zl-font-sm);
}

.last__title {
  margin: 0;
  font-weight: 600;
}

.last {
  background: var(--zl-color-primary-bg);
  border-color: #ccfbf1;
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

.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--zl-space-3);
}

.city {
  position: relative;
  min-height: 104px;
  border-radius: var(--zl-radius-lg);
  overflow: hidden;
  color: #fff;
  box-shadow: var(--zl-shadow-md);
}

.city__body {
  position: absolute;
  inset: auto 0 0 0;
  padding: var(--zl-space-3);
  background: linear-gradient(180deg, transparent, rgba(15, 23, 42, 0.55));
}

.city__name {
  margin: 0;
  font-size: var(--zl-font-lg);
  font-weight: 600;
}

.city__meta {
  margin: 2px 0 0;
  font-size: var(--zl-font-xs);
  opacity: 0.9;
}

.tip__title {
  margin: 0;
  font-size: var(--zl-font-sm);
  color: var(--zl-text-1);
}

.error {
  display: flex;
  flex-direction: column;
  gap: var(--zl-space-3);
  align-items: flex-start;
}

.error__text {
  margin: 0;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}
</style>
