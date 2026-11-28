<template>
  <div class="zl-page">
    <router-link to="/profile" class="back">← 返回</router-link>
    <h1 class="zl-title">我的收藏</h1>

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

    <div v-else class="list">
      <article v-for="item in items" :key="item.id" class="zl-card fav">
        <div class="fav__main">
          <p class="fav__title">
            {{ item.title }}
            <span class="fav__type">{{ item.targetType === 'poi' ? '景点' : '行程' }}</span>
          </p>
          <p class="zl-muted">
            {{ item.subtitle ?? '' }}
            <template v-if="item.note"> · {{ item.note }}</template>
          </p>
          <p v-if="item.category" class="fav__cat">{{ item.category }}</p>
        </div>
        <button class="remove" @click="remove(item)">取消</button>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { showConfirmDialog, showToast } from 'vant';
import type { FavoriteItem } from '@zhilv/contracts';
import { fetchFavorites, removeFavorite } from '@/api/http';

const items = ref<FavoriteItem[]>([]);
const loading = ref(true);
const error = ref('');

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
.back {
  display: inline-block;
  margin-bottom: var(--zl-space-2);
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.fav {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
}

.fav__main {
  flex: 1;
  min-width: 0;
}

.fav__title {
  margin: 0 0 2px;
  font-weight: 600;
  font-size: var(--zl-font-sm);
}

.fav__type {
  margin-left: var(--zl-space-1);
  font-size: 10px;
  font-weight: 400;
  color: var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  padding: 1px 6px;
  border-radius: var(--zl-radius-full);
}

.fav__cat {
  margin: 4px 0 0;
  font-size: 10px;
  color: var(--zl-text-3);
}

.remove {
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
