<template>
  <div class="zl-page detail-page">
    <!-- 封面：优先用实时图片，失败/缺失时回退自有封面，再回退渐变 -->
    <header :class="['hero', heroSrc ? 'hero--photo' : 'hero--plain']">
      <img v-if="heroSrc" :src="heroSrc" :alt="poi?.name" class="hero__img" @error="onHeroError" />
      <button class="hero__back" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <button class="hero__fav" aria-label="收藏" @click="toggleFavorite">
        <van-icon :name="favorited ? 'star' : 'star-o'" size="18" :color="favorited ? '#f59e0b' : '#475569'" />
      </button>
      <div v-if="poi" class="hero__body">
        <span class="hero__type">{{ typeText(poi.poiType) }} · {{ poi.destination.name }}</span>
        <h1 class="hero__title">{{ poi.name }}</h1>
      </div>
    </header>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="5" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <template v-else-if="poi">
      <!-- 介绍：只展示已审核通过的文案，未上线时不占位（设计 08 §7） -->
      <section v-if="poi.intro" class="zl-card">
        <p class="sec__title">景点介绍</p>
        <p class="intro">{{ poi.intro }}</p>
      </section>

      <!-- 关键信息 -->
      <section class="zl-card info">
        <div v-if="poi.openHours" class="info__row">
          <span class="info__k">开放时间</span>
          <span class="info__v">{{ poi.openHours }}</span>
        </div>
        <div v-if="poi.suggestedMinutes" class="info__row">
          <span class="info__k">建议时长</span>
          <span class="info__v">{{ durationText }}</span>
        </div>
        <div class="info__row">
          <span class="info__k">参考费用</span>
          <span class="info__v">{{ costText }}</span>
        </div>
        <div v-if="poi.address" class="info__row">
          <span class="info__k">地址</span>
          <span class="info__v">{{ poi.address }}</span>
        </div>
      </section>

      <!-- 图集：图片来自高德实时接口，只做展示，不下载不缓存（设计 08 §5） -->
      <section v-if="photos.length > 1" class="zl-card">
        <div class="gallery__head">
          <p class="sec__title">景点图片</p>
          <a
            v-if="amapLink"
            class="gallery__source"
            :href="amapLink"
            target="_blank"
            rel="noopener noreferrer"
          >
            图片来自高德地图
            <van-icon name="arrow" size="11" />
          </a>
          <span v-else class="gallery__source gallery__source--plain">图片来自高德地图</span>
        </div>
        <div class="gallery">
          <button
            v-for="(photo, index) in photos"
            :key="photo.url"
            type="button"
            class="gallery__item"
            :aria-label="photo.title ?? `查看第 ${index + 1} 张图片`"
            @click="openViewer(index)"
          >
            <img
              :src="photo.url"
              :alt="photo.title ?? poi.name"
              class="gallery__img"
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="onPhotoError(photo.url)"
            />
          </button>
        </div>
      </section>

      <!-- 适合人群与特点 -->
      <section v-if="poi.tags.length > 0" class="zl-card">
        <p class="sec__title">适合谁 · 特点</p>
        <div class="tags">
          <span v-for="tag in poi.tags" :key="tag" class="tag">{{ tag }}</span>
        </div>
      </section>

      <!-- 外部链接：只做跳转，不复制第三方内容 -->
      <section v-if="poi.links.length > 0" class="zl-card">
        <p class="sec__title">外部链接</p>
        <a
          v-for="link in poi.links"
          :key="link.url"
          :href="link.url"
          target="_blank"
          rel="noopener noreferrer"
          class="link-row"
          @click="onOutlinkClick(link.platform)"
        >
          <span>{{ link.platform }}</span>
          <van-icon name="arrow" size="13" />
        </a>
      </section>

      <!-- 关联贴士 -->
      <section v-if="poi.tips.length > 0" class="zl-card tips-card">
        <p class="sec__title">出行贴士</p>
        <div v-for="tip in poi.tips" :key="tip.id" class="tip">
          <p class="tip__title">{{ tip.title }}</p>
          <p class="tiny">{{ tip.content }}</p>
        </div>
      </section>

      <p class="footnote">
        开放时间与费用来自内容库，可能随季节调整；出行前请以官方公告为准。
      </p>
    </template>

    <!-- 底部操作 -->
    <div v-if="poi" class="cta-bar">
      <button class="cta cta--ghost" @click="toggleFavorite">
        {{ favorited ? '取消收藏' : '收藏' }}
      </button>
      <button class="cta cta--primary" @click="goPlan">用它规划行程</button>
    </div>

    <PhotoViewer
      :open="viewerOpen"
      :images="photos.map((photo) => photo.url)"
      :start-index="viewerIndex"
      :alt="poi?.name"
      @close="viewerOpen = false"
      @error="onPhotoError"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { showToast } from 'vant';
import type { PoiDetail } from '@zhilv/contracts';
import { addFavorite, fetchFavorites, fetchPoi, removeFavorite, reportEvent } from '@/api/http';
import PhotoViewer from '@/components/PhotoViewer.vue';

const route = useRoute();
const router = useRouter();

const poi = ref<PoiDetail | null>(null);
const loading = ref(true);
const error = ref('');
const coverFailed = ref(false);
/** 加载失败的第三方图片：逐张剔除，避免出现破图 */
const failedPhotoUrls = ref<string[]>([]);
const viewerOpen = ref(false);
const viewerIndex = ref(0);
const favorited = ref(false);
const favoriteId = ref<number | null>(null);
const busy = ref(false);

const poiId = computed(() => Number(route.params.id));

/** 可用图片：接口已经限到 6 张，这里只剔除加载失败的 */
const photos = computed(() =>
  (poi.value?.photos ?? []).filter((photo) => !failedPhotoUrls.value.includes(photo.url)),
);

/** 封面降级链：实时图片 → 自有封面 → 渐变占位 */
const heroSrc = computed(() => {
  if (photos.value.length > 0) return photos.value[0]?.url ?? null;
  if (coverFailed.value) return null;
  return poi.value?.coverUrl ?? null;
});

/** 图片合规标注要能跳到来源页；外链由内容补全任务写入 */
const amapLink = computed(
  () => poi.value?.links.find((link) => link.platform === '高德地图')?.url ?? null,
);

const durationText = computed(() => {
  const minutes = poi.value?.suggestedMinutes ?? 0;
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
});

const costText = computed(() => {
  const value = Number(poi.value?.avgCost ?? 0);
  return value > 0 ? `人均 ¥${value}` : '免费';
});

function typeText(type: string): string {
  const map: Record<string, string> = { sight: '景点', food: '餐饮', stay: '住宿' };
  return map[type] ?? type;
}

function back(): void {
  router.back();
}

function goPlan(): void {
  void router.push('/plan');
}

/** 外链点击埋点（FR-DATA-01）：新标签打开不影响当前页，fire-and-forget 即可 */
function onOutlinkClick(platform: string): void {
  const current = poi.value;
  if (!current) return;
  reportEvent({
    eventName: 'outlink_clicked',
    props: { platform, targetType: 'poi', poiId: current.id },
  });
}

/** 封面加载失败：是实时图片就剔掉换下一张/自有图，是自有图就退到渐变 */
function onHeroError(): void {
  const first = photos.value[0]?.url;
  if (first) failedPhotoUrls.value = [...failedPhotoUrls.value, first];
  else coverFailed.value = true;
}

/** 图集单张失败：从列表移除，不显示破图；全部失败时图集区自动隐藏 */
function onPhotoError(url: string): void {
  if (!failedPhotoUrls.value.includes(url)) {
    failedPhotoUrls.value = [...failedPhotoUrls.value, url];
  }
}

function openViewer(index: number): void {
  viewerIndex.value = index;
  viewerOpen.value = true;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  failedPhotoUrls.value = [];
  coverFailed.value = false;
  viewerOpen.value = false;
  try {
    if (!Number.isInteger(poiId.value) || poiId.value <= 0) throw new Error('内容编号不正确');
    const detail = await fetchPoi(poiId.value);
    poi.value = detail;
    favorited.value = detail.favorited;
    // 需要收藏记录 id 才能取消，列表接口已经带出
    const favorites = await fetchFavorites();
    const hit = favorites.find((item) => item.targetType === 'poi' && item.targetId === poiId.value);
    favoriteId.value = hit ? hit.id : null;
  } catch (err) {
    error.value = `加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

async function toggleFavorite(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    if (favorited.value && favoriteId.value !== null) {
      await removeFavorite(favoriteId.value);
      favorited.value = false;
      favoriteId.value = null;
      showToast('已取消收藏');
    } else {
      const created = await addFavorite({ targetType: 'poi', targetId: poiId.value });
      favorited.value = true;
      favoriteId.value = created.id;
      showToast('已收藏');
    }
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
/* ---------- 封面 ---------- */
.hero {
  position: relative;
  height: 240px;
  margin: calc(var(--zl-space-3) * -1) calc(var(--zl-space-4) * -1) var(--zl-space-3);
  overflow: hidden;
  display: flex;
  align-items: flex-end;
}

.hero--plain {
  background: linear-gradient(135deg, #1e3a5f 0%, #2d5b8e 55%, #3f6fa8 100%);
}

.hero__img {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hero--photo::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(
    to top,
    rgba(8, 15, 24, 0.9) 0%,
    rgba(8, 15, 24, 0.45) 48%,
    rgba(8, 15, 24, 0.15) 100%
  );
}

.hero__back,
.hero__fav {
  position: absolute;
  top: var(--zl-space-3);
  z-index: 3;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(6px);
}

.hero__back {
  left: var(--zl-space-4);
  color: var(--zl-text-1);
}

.hero__fav {
  right: var(--zl-space-4);
}

.hero__body {
  position: relative;
  z-index: 2;
  width: 100%;
  padding: var(--zl-space-4);
}

.hero__type {
  display: inline-block;
  margin-bottom: 6px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.86);
}

.hero__title {
  margin: 0;
  font-size: 24px;
  line-height: 1.25;
  font-weight: 700;
  color: #fff;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
}

/* ---------- 介绍与图集 ---------- */
.intro {
  margin: 8px 0 0;
  font-size: var(--zl-font-sm);
  line-height: 1.85;
  color: var(--zl-text-2);
  white-space: pre-line;
  word-break: break-word;
}

.gallery__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--zl-space-3);
}

.gallery__source {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
  font-size: 10.5px;
  color: var(--zl-text-3);
  text-decoration: none;
}

.gallery__source--plain {
  color: var(--zl-text-3);
}

.gallery {
  margin-top: 10px;
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
  -webkit-overflow-scrolling: touch;
}

.gallery::-webkit-scrollbar {
  display: none;
}

.gallery__item {
  flex: 0 0 116px;
  height: 84px;
  padding: 0;
  border: none;
  border-radius: 10px;
  overflow: hidden;
  background: var(--zl-border);
  cursor: pointer;
}

.gallery__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* ---------- 信息 ---------- */
.info__row {
  display: flex;
  align-items: flex-start;
  gap: var(--zl-space-3);
  padding: 9px 0;
  border-bottom: 1px solid var(--zl-border);
  font-size: var(--zl-font-sm);
}

.info__row:last-child {
  border-bottom: none;
}

.info__k {
  flex: 0 0 68px;
  color: var(--zl-text-3);
}

.info__v {
  flex: 1;
  text-align: right;
  color: var(--zl-text-1);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.link-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--zl-border);
  color: var(--zl-text-1);
  font-size: var(--zl-font-sm);
}

.link-row:last-child {
  border-bottom: none;
}

.tips-card .tip + .tip {
  margin-top: 10px;
}

.tip__title {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.footnote {
  margin: var(--zl-space-3) 0 0;
  font-size: 10.5px;
  line-height: 1.7;
  color: var(--zl-text-3);
}

/* ---------- 底部操作 ---------- */
.detail-page {
  padding-bottom: calc(var(--zl-tabbar-height) + 72px);
}

.cta-bar {
  position: fixed;
  left: 50%;
  bottom: var(--zl-tabbar-height);
  transform: translateX(-50%);
  width: 100%;
  max-width: var(--zl-content-width);
  display: flex;
  gap: 8px;
  padding: 10px var(--zl-space-4);
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--zl-border);
  z-index: 20;
}

.cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 11px 14px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--zl-border);
  background: #fff;
  color: var(--zl-text-1);
  flex: 1;
}

.cta--primary {
  flex: 1.4;
  border-color: var(--zl-color-primary);
  background: var(--zl-color-primary);
  color: #fff;
}

@media (min-width: 900px) {
  .hero {
    height: 280px;
    margin: 0 0 var(--zl-space-4);
    border-radius: var(--zl-radius-lg);
  }
}
</style>
