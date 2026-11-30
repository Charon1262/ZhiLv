<template>
  <div class="zl-page home">
    <!-- 顶栏：品牌 + 贴士 / 我的 -->
    <header class="appbar">
      <div class="brand">
        <span class="brand__logo">知</span>
        <span class="brand__name">知旅</span>
      </div>
      <div class="appbar__right">
        <button class="appbar__icon" aria-label="出行贴士" @click="go('/trips')">
          <van-icon name="info-o" size="18" />
        </button>
        <button class="appbar__icon" aria-label="我的" @click="go('/profile')">
          <van-icon name="user-o" size="18" />
        </button>
      </div>
    </header>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="5" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <template v-else>
      <!-- 规划入口 hero -->
      <div class="hero">
        <p class="hero__eyebrow">THESE DAYS · 想去哪</p>
        <p class="hero__title">下一次出行，交给知旅排</p>

        <div class="hero__form">
          <div class="hero__row">
            <van-icon name="location-o" size="14" />
            <span>{{ heroCities }}</span>
            <span class="hero__row-val">{{ cityCount }} 城</span>
          </div>
          <div v-if="lastCondition" class="hero__row">
            <van-icon name="clock-o" size="14" />
            <span>{{ dateRangeText }}</span>
            <span class="hero__row-val">{{ lastCondition.dayCount }} 天</span>
          </div>
          <div v-if="lastCondition" class="hero__row">
            <van-icon name="friends-o" size="14" />
            <span>{{ travelersText }}</span>
            <span class="hero__row-val">{{ crowdText }}</span>
          </div>
          <div class="hero__row">
            <van-icon name="gold-coin-o" size="14" />
            <span>预算 {{ budgetText }}</span>
          </div>
        </div>

        <button class="hero__cta" @click="go('/plan')">开始规划</button>

        <p class="hero__or">或换一种方式</p>
        <div class="hero__actions">
          <button class="tile" @click="go('/plan/chat')">
            <span class="tile__ico"><van-icon name="fire-o" size="15" /></span>
            <span class="tile__body">
              <b>直接说，帮你排</b>
              <em>一句话解析成行程</em>
            </span>
          </button>
          <button class="tile" @click="go('/plan/import')">
            <span class="tile__ico"><van-icon name="notes-o" size="15" /></span>
            <span class="tile__body">
              <b>导入一篇攻略</b>
              <em>转成可编辑行程</em>
            </span>
          </button>
        </div>
      </div>

      <!-- 我的行程 -->
      <div class="section-head">
        <h2 class="section-head__title">我的行程</h2>
        <button class="section-head__more" @click="go('/trips')">全部 <van-icon name="arrow" size="11" /></button>
      </div>

      <div v-if="!session.isLoggedIn" class="zl-card empty">
        <p class="zl-muted">登录后可以看到你的行程。</p>
        <van-button size="small" type="primary" to="/login">手机号登录</van-button>
      </div>

      <div v-else-if="(home?.trips.length ?? 0) === 0" class="zl-card empty">
        <p class="zl-muted">还没有行程，先做一个方案吧。</p>
        <van-button size="small" type="primary" to="/plan">开始规划</van-button>
      </div>

      <div v-else class="zl-list">
        <router-link
          v-for="trip in home?.trips ?? []"
          :key="trip.id"
          :to="`/trips/${trip.id}`"
          class="zl-card trip-card"
        >
          <span class="trip-thumb">{{ tripEmoji(trip.title) }}</span>
          <div class="grow">
            <p class="trip-title">{{ trip.title }}</p>
            <div class="trip-meta">
              <span>{{ statusText(trip.status) }}</span>
              <span>·</span>
              <span>已用 ¥{{ money(trip.spentAmount) }}</span>
              <span>·</span>
              <span>剩余 ¥{{ remaining(trip) }}</span>
            </div>
          </div>
          <van-icon name="arrow" size="14" class="chev" />
        </router-link>
      </div>

      <!-- 热门目的地 -->
      <div class="section-head">
        <h2 class="section-head__title">热门目的地</h2>
        <span class="section-head__more section-head__more--plain">
          已开通 {{ home?.hotDestinations.length ?? 0 }} 城
        </span>
      </div>

      <div v-if="(home?.hotDestinations.length ?? 0) === 0" class="zl-card empty">
        <p class="zl-muted">暂未开通城市。</p>
      </div>

      <div v-else class="city-grid">
        <div
          v-for="(city, index) in home?.hotDestinations ?? []"
          :key="city.id"
          :class="['city-card', city.coverUrl ? 'city-card--photo' : `city-${(index % 4) + 1}`]"
          @click="goCity(city.id)"
        >
          <img
            v-if="city.coverUrl"
            :src="city.coverUrl"
            :alt="city.name"
            class="city-cover"
            loading="lazy"
            @error="onCoverError(city.id)"
          />
          <div class="city-body">
            <p class="city-name">{{ city.name }}</p>
            <p class="city-sub">{{ city.poiCount }} 个景点</p>
          </div>
        </div>
      </div>

      <!-- 快捷入口 -->

    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { HomePayload, HomeTrip } from '@zhilv/contracts';
import { fetchHome } from '@/api/http';
import { useSessionStore } from '@/stores/session';

const router = useRouter();
const session = useSessionStore();

const home = ref<HomePayload | null>(null);
const loading = ref(true);
const error = ref('');

const lastCondition = computed(() => home.value?.lastCondition ?? null);

const cityCount = computed(() => lastCondition.value?.destinations.length ?? 0);
const heroCities = computed(() =>
  lastCondition.value ? lastCondition.value.destinations.join(' · ') : '想去哪儿？点下面开始',
);

const budgetText = computed(() => {
  const amount = lastCondition.value?.budgetAmount;
  return amount ? `¥${Number(amount).toLocaleString('zh-CN')}` : '还没填，先按你的想法来';
});

/** MM月DD日 - MM月DD日，与原型展示一致 */
const dateRangeText = computed(() => {
  const c = lastCondition.value;
  if (!c) return '';
  return `${formatMonthDay(c.startDate)} - ${formatMonthDay(addDays(c.startDate, c.dayCount - 1))}`;
});

const travelersText = computed(() => {
  const t = lastCondition.value?.travelers;
  if (!t) return '';
  const parts: string[] = [];
  if (t.adults > 0) parts.push(`${t.adults} 成人`);
  if ((t.children ?? 0) > 0) parts.push(`${t.children} 儿童`);
  if ((t.elders ?? 0) > 0) parts.push(`${t.elders} 老人`);
  return parts.join(' · ');
});

/** 右侧标签：有儿童→家庭，有老人→带长辈，情侣/朋友不在条件里，留空 */
const crowdText = computed(() => {
  const t = lastCondition.value?.travelers;
  if (!t) return '';
  if ((t.elders ?? 0) > 0) return '带长辈';
  if ((t.children ?? 0) > 0) return '家庭';
  return t.adults >= 3 ? '多人' : '轻装';
});

function formatMonthDay(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 原型用整数展示金额，这里统一不显示小数 */
function money(value: string): string {
  return Number(value).toFixed(0);
}

function remaining(trip: HomeTrip): string {
  const diff = Number(trip.budgetAmount) - Number(trip.spentAmount);
  return Math.max(0, diff).toFixed(0);
}

/** 无图片资源，用 emoji 做缩略图占位（原型同样用 emoji） */
function tripEmoji(title: string): string {
  if (title.includes('苏州')) return '🏯';
  if (title.includes('杭州')) return '🌿';
  if (title.includes('南京')) return '🏛️';
  return '🗺️';
}

function statusText(status: string): string {
  const map: Record<string, string> = {
    draft: '草稿',
    confirmed: '进行中',
    archived: '已结束',
    deleted: '已删除',
  };
  return map[status] ?? status;
}

/** 后端重启窗口内自动重试的次数上限（约 9 秒，实测一次重启的停机时长） */
const AUTO_RETRY_LIMIT = 3;
const AUTO_RETRY_DELAY = 3_000;
let autoRetryCount = 0;

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    home.value = await fetchHome();
    autoRetryCount = 0;
  } catch (err) {
    const message = (err as Error).message;
    error.value = `加载失败：${message}`;

    // 服务重启导致的失败会自己恢复，别让用户盯着错误页手动点重试
    if (message.includes('正在重启') && autoRetryCount < AUTO_RETRY_LIMIT) {
      autoRetryCount += 1;
      window.setTimeout(() => void load(), AUTO_RETRY_DELAY);
    }
  } finally {
    loading.value = false;
  }
}

function go(path: string): void {
  void router.push(path);
}

/** 封面加载失败就清空地址，卡片自动回退到渐变色 */
function onCoverError(destinationId: number): void {
  const city = home.value?.hotDestinations.find((item) => item.id === destinationId);
  if (city) city.coverUrl = null;
}

function goCity(destinationId: number): void {
  void router.push(`/destinations/${destinationId}`);
}

onMounted(load);
</script>

<style scoped>
/* ---------- 顶栏 ---------- */
.appbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 0 12px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
}

.brand__logo {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: var(--zl-color-primary);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
}

.brand__name {
  font-size: 15px;
  font-weight: 600;
}

.appbar__right {
  display: flex;
  gap: 4px;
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

/* ---------- 规划入口 hero ---------- */
.hero {
  position: relative;
  overflow: hidden;
  border-radius: 22px;
  padding: 18px 18px 16px;
  color: #fff;
  background: linear-gradient(150deg, #1f3a5f 0%, #2b537f 52%, #35618f 100%);
  box-shadow: 0 14px 34px rgba(31, 58, 95, 0.26);
}

.hero::after {
  content: '';
  position: absolute;
  right: -40px;
  top: -60px;
  width: 190px;
  height: 190px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.07);
}

.hero__eyebrow {
  margin: 0;
  font-size: 11.5px;
  letter-spacing: 1.2px;
  opacity: 0.72;
}

.hero__title {
  margin: 5px 0 0;
  font-size: 21px;
  font-weight: 700;
  letter-spacing: 0.2px;
}

.hero__form {
  position: relative;
  z-index: 1;
  margin-top: 13px;
  padding: 10px 11px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.13);
  border: 1px solid rgba(255, 255, 255, 0.16);
  display: grid;
  gap: 8px;
}

.hero__row {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.92);
}

.hero__row + .hero__row {
  border-top: 1px dashed rgba(255, 255, 255, 0.2);
  padding-top: 8px;
}

.hero__row-val {
  margin-left: auto;
  opacity: 0.7;
  font-size: 11.5px;
}

.hero__cta {
  position: relative;
  z-index: 1;
  width: 100%;
  margin-top: 12px;
  padding: 11px;
  border: none;
  border-radius: 13px;
  background: #fff;
  color: #1f3a5f;
  font-size: 14px;
  font-weight: 600;
}

.hero__or {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 10px 0 0;
  font-size: 10px;
  letter-spacing: 0.5px;
  color: rgba(255, 255, 255, 0.62);
}

.hero__or::before,
.hero__or::after {
  content: '';
  flex: 1;
  height: 1px;
  background: rgba(255, 255, 255, 0.18);
}

.hero__actions {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin-top: 8px;
}

.tile {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.16);
  border: 1px solid rgba(255, 255, 255, 0.26);
  color: #fff;
  text-align: left;
}

.tile__ico {
  width: 27px;
  height: 27px;
  flex: none;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.2);
  display: grid;
  place-items: center;
}

.tile__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.tile__body b {
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}

.tile__body em {
  font-style: normal;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.76);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---------- 段落标题 ---------- */
.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 22px 2px 10px;
}

.section-head__title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.section-head__more {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  color: var(--zl-color-primary);
}

.section-head__more--plain {
  color: var(--zl-text-3);
}

/* ---------- 行程卡 ---------- */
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

.chev {
  color: var(--zl-text-3);
}

/* ---------- 热门目的地 ---------- */
.city-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.city-card {
  position: relative;
  height: 96px;
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  padding: 11px;
  color: #fff;
  box-shadow: var(--zl-shadow-sm);
}

.city-card::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(12, 20, 30, 0.72), rgba(12, 20, 30, 0.05));
}

.city-1 {
  background: linear-gradient(135deg, #4d7ea8, #2c5a80);
}
.city-2 {
  background: linear-gradient(135deg, #7a8f6a, #4f6547);
}
.city-3 {
  background: linear-gradient(135deg, #b08663, #8a6446);
}
.city-4 {
  background: linear-gradient(135deg, #8b7ba8, #62557f);
}

.city-card--photo {
  background: #e2e8f0;
}

.city-cover {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/*
 * 照片版需要自己的一层压暗渐变：原来的 ::before 是首个子元素，
 * 会被后插入的 <img> 盖住，导致白字压在亮部看不见。
 */
.city-card--photo::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(to top, rgba(12, 20, 30, 0.82) 0%, rgba(12, 20, 30, 0.28) 46%, rgba(12, 20, 30, 0.06) 100%);
}

.city-body {
  position: relative;
  z-index: 2;
}

.city-name {
  position: relative;
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.city-sub {
  position: relative;
  margin: 0;
  font-size: 10.5px;
  opacity: 0.82;
}

/* ---------- 快捷入口 ---------- */
.quick-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 16px;
}

.quick {
  display: grid;
  gap: 6px;
  justify-items: center;
  padding: 12px 8px;
  background: #fff;
  border: 1px solid var(--zl-border);
  border-radius: 13px;
  font-size: 12px;
  font-weight: 500;
  color: var(--zl-text-2);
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
/* 宽屏：热门目的地铺成四列，避免单张过宽被裁成细长条 */
/*
 * auto-fit 而不是固定列数：城市数量变化时自动增减列，
 * 只有 4 个城市时也不会在最右边留一个空槽。
 */
@media (min-width: 620px) {
  .city-grid {
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  }
}

@media (min-width: 900px) {
  .city-card {
    height: 112px;
  }
}
</style>
