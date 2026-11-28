<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">标签与理由</h2>
        <p class="page-desc">四域标签维护，以及标签组合到推荐理由的映射规则。</p>
      </div>
      <el-tag type="warning" effect="plain">M15 · 待接入</el-tag>
    </div>

    <el-card shadow="never">
      <el-empty description="接口接入后在此展示列表">
        <p class="plan">计划能力：标签增删改、组合规则优先级、命中预览</p>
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