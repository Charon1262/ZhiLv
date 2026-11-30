<template>
  <div class="zl-page">
    <header class="appbar">
      <h1 class="appbar__title">我的收藏</h1>
      <span class="appbar__count">{{ items.length }} 条</span>
    </header>

    <div class="seg">
      <button
        v-for="tab in filters"
        :key="tab.value"
        :class="['seg__item', filter === tab.value ? 'is-on' : '']"
        @click="filter = tab.value"
      >
        {{ tab.label }}
      </button>
    </div>

    <section v-if="loading" class="zl-card">
      <van-skeleton title :rows="4" />
    </section>

    <section v-else-if="error" class="zl-card">
      <p class="err">{{ error }}</p>
      <van-button size="small" plain type="primary" @click="load">重试</van-button>
    </section>

    <section v-else-if="items.length === 0" class="zl-card empty">
      <p class="zl-muted">还没有收藏，去城市页点 ☆ 收藏感兴趣的景点。</p>
      <van-button size="small" type="primary" to="/home">去逛逛</van-button>
    </section>

    <section v-else-if="filtered.length === 0" class="zl-card empty">
      <p class="zl-muted">该分类下暂无收藏。</p>
    </section>

    <div v-else class="zl-list">
      <article v-for="item in filtered" :key="item.id" class="zl-card fav">
        <div class="fav-main">
          <p class="fav-title">
            {{ item.title }}
            <span class="badge">{{ typeLabel(item) }}</span>
          </p>
          <p class="zl-muted">
            {{ item.subtitle ?? '' }}
            <template v-if="item.note"> · {{ item.note }}</template>
          </p>
          <span v-if="item.category" class="badge badge--category">{{ item.category }}</span>
        </div>
        <button class="remove" @click="remove(item)">取消</button>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { showConfirmDialog, showToast } from 'vant';
import type { FavoriteItem } from '@zhilv/contracts';
import { fetchFavorites, removeFavorite } from '@/api/http';

type FilterValue = 'all' | 'sight' | 'food' | 'stay' | 'trip';

const items = ref<FavoriteItem[]>([]);
const loading = ref(true);
const error = ref('');
const filter = ref<FilterValue>('all');

const filters: Array<{ label: string; value: FilterValue }> = [
  { label: '全部', value: 'all' },
  { label: '景点', value: 'sight' },
  { label: '美食', value: 'food' },
  { label: '住宿', value: 'stay' },
  { label: '行程', value: 'trip' },
];

const filtered = computed(() => {
  if (filter.value === 'all') return items.value;
  if (filter.value === 'trip') return items.value.filter((item) => item.targetType === 'trip');
  return items.value.filter((item) => item.poiType === filter.value);
});

function typeLabel(item: FavoriteItem): string {
  if (item.targetType === 'trip') return '行程';
  const map: Record<string, string> = { sight: '景点', food: '美食', stay: '住宿' };
  return map[item.poiType ?? ''] ?? '景点';
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    items.value = await fetchFavorites();
  } catch (err) {
    error.value = `加载失败：${(err as Error).message}`;
  } finally {
    loading.value = false;
  }
}

async function remove(item: FavoriteItem): Promise<void> {
  try {
    await showConfirmDialog({ title: '取消收藏？', message: item.title });
  } catch {
    return;
  }
  try {
    await removeFavorite(item.id);
    items.value = items.value.filter((row) => row.id !== item.id);
    showToast('已取消');
  } catch (err) {
    showToast((err as Error).message);
  }
}

onMounted(load);
</script>

<style scoped>
.appbar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 2px 0 12px;
}

.appbar__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}

.appbar__count {
  font-size: 11.5px;
  color: var(--zl-text-3);
}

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
  font-size: 12px;
  font-weight: 500;
  color: var(--zl-text-3);
}

.seg__item.is-on {
  background: #fff;
  color: var(--zl-text-1);
  box-shadow: var(--zl-shadow-sm);
}

.fav {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
}

.fav-main {
  flex: 1;
  min-width: 0;
}

.fav-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 3px;
  font-weight: 600;
  font-size: var(--zl-font-sm);
}

.badge {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 400;
  background: #f1f5f9;
  color: var(--zl-text-2);
}

.badge--category {
  display: inline-flex;
  margin-top: 4px;
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.remove {
  flex: none;
  border: none;
  background: none;
  color: var(--zl-color-danger);
  font-size: var(--zl-font-xs);
  padding: 0;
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
</style>