<template>
  <div class="zl-page not-found">
    <van-empty image="error" description="页面不存在">
      <van-button round type="primary" size="small" to="/home">回到首页</van-button>
    </van-empty>
  </div>
</template>

<script setup lang="ts">
// 404：未匹配到路由时展示
</script>

<style scoped>
.not-found {
  display: grid;
  place-items: center;
}
</style>
