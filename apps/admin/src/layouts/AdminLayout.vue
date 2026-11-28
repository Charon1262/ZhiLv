<template>
  <el-container class="layout">
    <el-aside width="216px" class="layout__aside">
      <div class="brand">
        <span class="brand__mark">知</span>
        <span class="brand__text">知旅 · 运营后台</span>
      </div>

      <el-menu :default-active="activeMenu" router class="menu">
        <el-menu-item index="/dashboard">
          <el-icon><DataLine /></el-icon>
          <span>数据看板</span>
        </el-menu-item>
        <el-menu-item index="/content">
          <el-icon><Place /></el-icon>
          <span>内容库</span>
        </el-menu-item>
        <el-menu-item index="/tags">
          <el-icon><CollectionTag /></el-icon>
          <span>标签与理由</span>
        </el-menu-item>
        <el-menu-item index="/tips">
          <el-icon><ChatDotSquare /></el-icon>
          <span>场景贴士</span>
        </el-menu-item>
        <el-menu-item index="/links">
          <el-icon><Link /></el-icon>
          <span>外链管理</span>
        </el-menu-item>
        <el-menu-item index="/users">
          <el-icon><User /></el-icon>
          <span>账号与日志</span>
        </el-menu-item>
      </el-menu>
    </el-aside>

    <el-container>
      <el-header class="layout__header">
        <span class="layout__crumb">{{ currentTitle }}</span>
        <el-tag type="info" effect="plain" size="small">本地开发环境</el-tag>
      </el-header>
      <el-main class="layout__main">
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import {
  ChatDotSquare,
  CollectionTag,
  DataLine,
  Link,
  Place,
  User,
} from '@element-plus/icons-vue';

const route = useRoute();
const activeMenu = computed(() => route.path);

const titleMap: Record<string, string> = {
  '/dashboard': '数据看板',
  '/content': '内容库',
  '/tags': '标签与理由',
  '/tips': '场景贴士',
  '/links': '外链管理',
  '/users': '账号与日志',
};

const currentTitle = computed(() => titleMap[route.path] ?? '运营后台');
</script>

<style scoped>
.layout {
  height: 100vh;
}

.layout__aside {
  background: #ffffff;
  border-right: 1px solid var(--zl-border);
  display: flex;
  flex-direction: column;
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  padding: var(--zl-space-4);
  border-bottom: 1px solid var(--zl-border);
}

.brand__mark {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: var(--zl-color-primary);
  color: #fff;
  font-weight: 600;
}

.brand__text {
  font-weight: 600;
  font-size: var(--zl-font-md);
}

.menu {
  border-right: none;
  flex: 1;
}

.layout__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #fff;
  border-bottom: 1px solid var(--zl-border);
}

.layout__crumb {
  font-weight: 600;
}

.layout__main {
  padding: var(--zl-space-5);
}
</style>
