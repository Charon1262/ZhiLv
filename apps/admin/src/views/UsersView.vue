<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">账号与日志</h2>
        <p class="page-desc">游客账号治理、后台账号与角色、操作日志检索。</p>
      </div>
      <el-tag type="warning" effect="plain">M18 / M19 · 待接入</el-tag>
    </div>

    <el-card shadow="never">
      <el-empty description="接口接入后在此展示列表">
        <p class="plan">计划能力：账号停用解封、角色授权、按操作人与目标检索日志</p>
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