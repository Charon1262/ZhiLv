<template>
  <div class="zl-page">
    <!-- 城市风貌：优先用运营配置的封面图，没有则回退渐变色 -->
    <header :class="['hero', heroCover ? 'hero--photo' : heroFallbackClass]">
      <img
        v-if="heroCover"
        :src="heroCover"
        :alt="city?.name ?? '城市'"
        class="hero__img"
        @error="coverFailed = true"
      />
      <button class="hero__back" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <div class="hero__body">
        <h1 class="hero__title">{{ city?.name ?? '城市' }}</h1>
        <p class="hero__intro">{{ city?.intro ?? '正在加载…' }}</p>
      </div>
    </header>

    <!-- 城市天气 -->
    <WeatherCard v-if="destinationId" :destination-id="destinationId" class="weather-slot" />

    <div v-if="tips.length > 0" class="tips">
      <p v-for="tip in tips" :key="tip.id" class="tip">
        <span class="tip__dot" />{{ tip.title }}
      </p>
    </div>

    <div class="filters">
      <span
        v-for="item in filters"
        :key="item.value"
        :class="['chip', activeType === item.value ? 'chip--on' : '']"
        @click="changeType(item.value)"
      >
        {{ item.label }}
      </span>
    </div>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="4" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <section v-else-if="pois.length === 0" class="zl-card">
      <p class="zl-muted">该分类下暂时没有内容。</p>
    </section>

    <div v-else class="zl-list">
      <article
        v-for="poi in pois"
        :key="poi.id"
        class="zl-card poi poi--link"
        role="link"
        tabindex="0"
        @click="openPoi(poi.id)"
        @keyup.enter="openPoi(poi.id)"
      >
        <!-- 自有封面优先；没有时按城市列表上限取一张高德实时图，取不到保留占位 -->
        <div :class="['poi__thumb', coverOf(poi) ? '' : 'poi__thumb--plain']">
          <img
            v-if="coverOf(poi)"
            :src="coverOf(poi) ?? ''"
            :alt="poi.name"
            class="poi__thumb-img"
            loading="lazy"
            @error="onCoverError(poi)"
          />
          <span v-else class="poi__thumb-text">{{ poi.name.slice(0, 2) }}</span>
        </div>

        <div class="poi__main">
          <div class="poi__head">
            <h2 class="poi__name">{{ poi.name }}</h2>
            <button class="star" :class="{ 'star--on': favorited.has(poi.id) }" @click="toggle(poi)">
              {{ favorited.has(poi.id) ? '★' : '☆' }}
            </button>
          </div>
          <p class="zl-muted">
            {{ typeText(poi.poiType) }}
            <template v-if="poi.suggestedMinutes"> · 建议 {{ poi.suggestedMinutes }} 分钟</template>
            <template v-if="Number(poi.avgCost) > 0"> · 人均 ¥{{ poi.avgCost }}</template>
          </p>
          <p v-if="poi.openHours" class="zl-muted">{{ poi.openHours }}</p>
          <div class="tags">
            <span v-for="tag in poi.tags" :key="tag" class="tag">{{ tag }}</span>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import WeatherCard from '@/components/WeatherCard.vue';
import { showToast } from 'vant';
import type { DestinationItem, PoiCard, TipCard } from '@zhilv/contracts';
import {
  addFavorite,
  fetchDestinationPois,
  fetchDestinationTips,
  fetchDestinations,
  fetchFavorites,
  fetchPoiCovers,
  removeFavorite,
} from '@/api/http';

const route = useRoute();
const destinationId = computed(() => Number(route.params.id));

const router = useRouter();
const city = ref<DestinationItem | null>(null);
/** 封面加载失败时回退渐变，避免碎图 */
const coverFailed = ref(false);

/** 没有封面时按 id 稳定取一个渐变底，和首页城市卡同一套视觉 */
const heroFallbackClass = computed(() => `city-${((city.value?.id ?? 1) % 4) + 1}`);

/** 实际展示的封面：加载失败视为没有 */
const heroCover = computed(() => (coverFailed.value ? null : city.value?.coverUrl ?? null));

function openPoi(poiId: number): void {
  void router.push(`/pois/${poiId}`);
}

function back(): void {
  router.back();
}
const pois = ref<PoiCard[]>([]);
const tips = ref<TipCard[]>([]);
const loading = ref(true);
const error = ref('');
const activeType = ref<string>('');
const favorited = reactive(new Map<number, number>());

/* ---------- 卡片封面：自有封面优先，缺图时按城市取一批实时图（08 §17） ---------- */

/** 单次与单页都最多 6 个：这是列表页，不能像详情页那样按需无限取 */
const COVER_BATCH = 6;
/** 实时封面只留在内存里，合规要求图片不落库不缓存 */
const liveCovers = ref<Record<number, string>>({});
const failedCoverIds = ref<number[]>([]);
/** 每次进入城市页只取一批，切分类不重复消耗配额 */
let coversRequested = false;

function coverOf(poi: PoiCard): string | null {
  if (poi.coverUrl) return poi.coverUrl;
  if (failedCoverIds.value.includes(poi.id)) return null;
  return liveCovers.value[poi.id] ?? null;
}

function onCoverError(poi: PoiCard): void {
  if (poi.coverUrl) {
    poi.coverUrl = null;
    return;
  }
  if (!failedCoverIds.value.includes(poi.id)) {
    failedCoverIds.value = [...failedCoverIds.value, poi.id];
  }
}

async function loadCovers(): Promise<void> {
  if (coversRequested) return;
  const ids = pois.value
    .filter((poi) => !poi.coverUrl && !liveCovers.value[poi.id])
    .slice(0, COVER_BATCH)
    .map((poi) => poi.id);
  if (ids.length === 0) return;

  coversRequested = true;
  try {
    const items = await fetchPoiCovers(ids);
    if (items.length === 0) return;
    const next = { ...liveCovers.value };
    for (const item of items) next[item.poiId] = item.url;
    liveCovers.value = next;
  } catch {
    // 取图失败不打扰用户：保留占位，详情页仍可看图
  }
}

const filters = [
  { label: '全部', value: '' },
  { label: '景点', value: 'sight' },
  { label: '餐饮', value: 'food' },
  { label: '住宿', value: 'stay' },
];

function typeText(type: string): string {
  const map: Record<string, string> = { sight: '景点', food: '餐饮', stay: '住宿' };
  return map[type] ?? type;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const [dests, list, tipList] = await Promise.all([
      fetchDestinations(),
      fetchDestinationPois(destinationId.value, activeType.value || undefined),
      fetchDestinationTips(destinationId.value),
    ]);
    city.value = dests.find((item) => item.id === destinationId.value) ?? null;
    pois.value = list;
    tips.value = tipList;
    void loadCovers();
  } catch (err) {
    error.value = `加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

async function loadFavorites(): Promise<void> {
  try {
    const list = await fetchFavorites();
    favorited.clear();
    for (const item of list) {
      if (item.targetType === 'poi') favorited.set(item.targetId, item.id);
    }
  } catch {
    // 未登录时忽略
  }
}

async function changeType(value: string): Promise<void> {
  activeType.value = value;
  await load();
}

async function toggle(poi: PoiCard): Promise<void> {
  const existing = favorited.get(poi.id);
  try {
    if (existing) {
      await removeFavorite(existing);
      favorited.delete(poi.id);
      showToast('已取消收藏');
    } else {
      const result = await addFavorite({ targetType: 'poi', targetId: poi.id });
      favorited.set(poi.id, result.id);
      showToast('已收藏');
    }
  } catch (err) {
    showToast((err as Error).message);
  }
}

onMounted(async () => {
  await load();
  await loadFavorites();
});
</script>

<style scoped>
.weather-slot {
  margin-bottom: var(--zl-space-3);
}

/* 卡片可点：给一个轻量的可点击反馈 */
.poi--link {
  cursor: pointer;
  transition: box-shadow 0.15s ease, transform 0.15s ease;
}

.poi--link:active {
  transform: scale(0.995);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
}

/* ---------- 城市风貌 ---------- */
.hero {
  position: relative;
  margin: calc(var(--zl-space-3) * -1) calc(var(--zl-space-4) * -1) var(--zl-space-4);
  height: 200px;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
}

.hero__img {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 渐变色兜底：没有封面时不留白块 */
.hero.city-1 { background: linear-gradient(135deg, #1e3a5f, #2d5b8e); }
.hero.city-2 { background: linear-gradient(135deg, #2f4f2f, #4a6b3a); }
.hero.city-3 { background: linear-gradient(135deg, #4a3b2a, #6b5540); }
.hero.city-4 { background: linear-gradient(135deg, #3a2f4a, #55406b); }

/* 压在照片上的压暗层，否则白字在亮部看不清 */
.hero--photo::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(to top, rgba(10, 18, 28, 0.82) 0%, rgba(10, 18, 28, 0.35) 55%, rgba(10, 18, 28, 0.12) 100%);
}

.hero__back {
  position: absolute;
  top: var(--zl-space-3);
  left: var(--zl-space-4);
  z-index: 3;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.86);
  color: var(--zl-text-1);
  backdrop-filter: blur(6px);
}

.hero__body {
  position: relative;
  z-index: 2;
  padding: var(--zl-space-4);
  width: 100%;
}

.hero__title {
  margin: 0 0 4px;
  font-size: 24px;
  font-weight: 700;
  color: #fff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
}

.hero__intro {
  margin: 0;
  font-size: var(--zl-font-xs);
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.88);
  max-width: 92%;
}

/* 宽屏下不要撑满整个内容栏高度 */
@media (min-width: 900px) {
  .hero {
    height: 240px;
    border-radius: var(--zl-radius-lg);
    margin: 0 0 var(--zl-space-4);
  }
}
.back {
  display: inline-block;
  margin-bottom: var(--zl-space-2);
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.head {
  margin-bottom: var(--zl-space-3);
}

.head__title {
  margin: 0 0 var(--zl-space-1);
  font-size: var(--zl-font-xl);
}

.tips {
  padding: var(--zl-space-3);
  border-radius: var(--zl-radius-md);
  background: #fffbeb;
  margin-bottom: var(--zl-space-3);
}

.tip {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  margin: 2px 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-color-warning);
}

.tip__dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--zl-color-warning);
}

.filters {
  display: flex;
  gap: var(--zl-space-2);
  margin-bottom: var(--zl-space-3);
}

.chip {
  padding: 5px 14px;
  border-radius: var(--zl-radius-full);
  border: 1px solid var(--zl-border);
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
  background: #fff;
}

.chip--on {
  border-color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-weight: 600;
}

.poi {
  display: flex;
  align-items: stretch;
  gap: var(--zl-space-3);
}

/* 缩略图：缺图时用主题浅底 + 名称首字，和时间轴卡片的占位逻辑保持一致 */
.poi__thumb {
  position: relative;
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: var(--zl-radius-md);
  overflow: hidden;
  background: var(--zl-color-primary-bg);
}

.poi__thumb--plain {
  display: grid;
  place-items: center;
}

.poi__thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.poi__thumb-text {
  font-size: var(--zl-font-lg);
  font-weight: 600;
  color: var(--zl-color-primary);
  opacity: 0.7;
}

.poi__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--zl-space-2);
}

.poi__name {
  margin: 0 0 var(--zl-space-1);
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.star {
  border: none;
  background: none;
  font-size: 20px;
  line-height: 1;
  color: var(--zl-text-3);
  padding: 0;
}

.star--on {
  color: var(--zl-color-accent);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zl-space-1);
  margin-top: var(--zl-space-2);
}

.tag {
  font-size: 10px;
  color: var(--zl-text-3);
  background: #f1f5f9;
  padding: 2px 8px;
  border-radius: var(--zl-radius-full);
}

.err {
  margin: 0 0 var(--zl-space-3);
  color: var(--zl-color-danger);
  font-size: var(--zl-font-sm);
}
</style>
