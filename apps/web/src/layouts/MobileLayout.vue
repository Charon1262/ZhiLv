<template>
  <div class="layout">
    <main class="layout__main">
      <router-view />
    </main>

    <!-- 底部导航：与原型一致（首页 / 行程 / 收藏 / 我的），不含「规划」 -->
    <van-tabbar v-model="active" route active-color="#0f766e" inactive-color="#94a3b8">
      <van-tabbar-item to="/home" icon="home-o">首页</van-tabbar-item>
      <van-tabbar-item to="/trips" icon="notes-o">行程</van-tabbar-item>
      <van-tabbar-item to="/favorites" icon="star-o">收藏</van-tabbar-item>
      <van-tabbar-item to="/profile" icon="user-o">我的</van-tabbar-item>
    </van-tabbar>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

const active = ref(0);
</script>

<style scoped>
.layout {
  min-height: 100vh;
}

.layout__main {
  min-height: 100vh;
}
</style>
