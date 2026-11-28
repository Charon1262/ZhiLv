<template>
  <div class="zl-page">
    <router-link to="/home" class="back">← 返回</router-link>

    <header class="head">
      <h1 class="head__title">{{ city?.name ?? '城市' }}</h1>
      <p class="zl-muted">{{ city?.intro ?? '正在加载…' }}</p>
    </header>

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

    <div v-else class="list">
      <article v-for="poi in pois" :key="poi.id" class="zl-card poi">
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
import { useRoute } from 'vue-router';
import { showToast } from 'vant';
import type { DestinationItem, PoiCard, TipCard } from '@zhilv/contracts';
import {
  addFavorite,
  fetchDestinationPois,
  fetchDestinationTips,
  fetchDestinations,
  fetchFavorites,
  removeFavorite,
} from '@/api/http';

const route = useRoute();
const destinationId = computed(() => Number(route.params.id));

const city = ref<DestinationItem | null>(null);
const pois = ref<PoiCard[]>([]);
const tips = ref<TipCard[]>([]);
const loading = ref(true);
const error = ref('');
const activeType = ref<string>('');
const favorited = reactive(new Map<number, number>());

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
