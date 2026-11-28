<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">场景贴士</h2>
        <p class="page-desc">贴士素材与挂载、触发条件配置。</p>
      </div>
      <el-tag type="warning" effect="plain">M16 · 待接入</el-tag>
    </div>

    <el-card shadow="never">
      <el-empty description="接口接入后在此展示列表">
        <p class="plan">计划能力：贴士编辑、挂载目的地/景点/标签、按时段与人群触发</p>
      </el-empty>
    </el-card>
  </div>
</template>

<script setup lang="ts">
// 骨架阶段占位：对应模块开发时替换为真实列表与操作
</script>

<style scoped>
.plan {
  margin: 0;
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}
</style>