<template>
  <div class="layout">
    <main class="layout__main">
      <router-view />
    </main>

    <van-tabbar v-model="active" route active-color="#0f766e" inactive-color="#94a3b8">
      <van-tabbar-item to="/home" icon="home-o">首页</van-tabbar-item>
      <van-tabbar-item to="/plan" icon="add-o">规划</van-tabbar-item>
      <van-tabbar-item to="/trips" icon="notes-o">行程</van-tabbar-item>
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
