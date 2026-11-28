<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">外链管理</h2>
        <p class="page-desc">内容关联的外部链接及其有效性检测。</p>
      </div>
      <el-tag type="warning" effect="plain">M17 · 待接入</el-tag>
    </div>

    <el-card shadow="never">
      <el-empty description="接口接入后在此展示列表">
        <p class="plan">计划能力：链接列表、批量检测任务、失效占比统计</p>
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