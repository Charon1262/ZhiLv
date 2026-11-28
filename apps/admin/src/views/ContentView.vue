<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">内容库</h2>
        <p class="page-desc">城市内容的新增、编辑、字段级校准与上下架。</p>
      </div>
      <el-tag type="warning" effect="plain">M14 · 待接入</el-tag>
    </div>

    <el-card shadow="never">
      <el-empty description="接口接入后在此展示列表">
        <p class="plan">计划能力：按城市/类型筛选、字段校准、上架下架、三方同步结果</p>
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