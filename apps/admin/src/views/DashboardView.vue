<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">数据看板</h2>
        <p class="page-desc">方案采用链路、内容供给健康度、输入方式分布。</p>
      </div>
      <el-tag :type="healthy ? 'success' : 'danger'" effect="plain">
        {{ healthy ? '服务正常' : '服务异常' }}
      </el-tag>
    </div>

    <el-row :gutter="16">
      <el-col :span="6" v-for="card in cards" :key="card.label">
        <el-card shadow="never">
          <div class="stat">
            <span class="stat__label">{{ card.label }}</span>
            <span class="stat__value">{{ card.value }}</span>
            <span class="stat__hint">{{ card.hint }}</span>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" style="margin-top: 16px">
      <template #header>
        <span>环境自检</span>
      </template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="API 状态">{{ health?.status ?? '检测中' }}</el-descriptions-item>
        <el-descriptions-item label="运行时长">
          {{ health ? `${health.uptimeSeconds} 秒` : '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="PostgreSQL">
          {{ health?.checks.database.ok ? '已连接' : '未连接' }}
        </el-descriptions-item>
        <el-descriptions-item label="Redis">
          {{ health?.checks.redis.ok ? '已连接' : '未连接' }}
        </el-descriptions-item>
      </el-descriptions>
      <p class="hint">指标接口（M20）接入后，上方卡片替换为真实数据。</p>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { fetchHealth, type HealthPayload } from '@/api/http';

const health = ref<HealthPayload | null>(null);
const healthy = computed(() => health.value?.status === 'ok');

const cards = [
  { label: '方案生成数', value: '--', hint: 'M20 看板' },
  { label: '保存转化率', value: '--', hint: '生成 → 保存' },
  { label: '导出转化率', value: '--', hint: '保存 → 导出' },
  { label: '内容覆盖率', value: '--', hint: '字段完整度' },
];

onMounted(async () => {
  try {
    health.value = await fetchHealth();
  } catch {
    health.value = null;
  }
});
</script>

<style scoped>
.stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.stat__label {
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.stat__value {
  font-size: 26px;
  font-weight: 600;
}

.stat__hint {
  color: var(--zl-text-3);
  font-size: var(--zl-font-xs);
}

.hint {
  margin: 12px 0 0;
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}
</style>
