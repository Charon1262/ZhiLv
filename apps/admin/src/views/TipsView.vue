<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">场景贴士</h2>
        <p class="page__desc">贴士按城市或点位挂载，命中后展示在行程页，同一行程当天可关闭一次。</p>
      </div>
      <el-button type="primary" @click="openCreate">新建贴士</el-button>
    </header>

    <el-card shadow="never">
      <el-table :data="tips" v-loading="loading" size="small">
        <el-table-column prop="id" label="ID" width="64" />
        <el-table-column prop="title" label="标题" min-width="200" />
        <el-table-column label="内容" min-width="260">
          <template #default="{ row }">
            <span class="ellipsis">{{ row.content }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="row.status === 'online' ? 'success' : 'info'" size="small">
              {{ row.status === 'online' ? '生效中' : '已下线' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="挂载" width="80">
          <template #default="{ row }">{{ row.targetCount }} 处</template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link @click="toggle(row)">
              {{ row.status === 'online' ? '下线' : '上线' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialog" :title="editing ? '编辑贴士' : '新建贴士'" width="560px">
      <el-form label-position="top" size="small">
        <el-form-item label="标题">
          <el-input v-model="form.title" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="form.content" type="textarea" :rows="4" maxlength="2000" show-word-limit />
        </el-form-item>
        <el-form-item label="挂载城市">
          <el-select v-model="form.destinationIds" multiple placeholder="选择城市" style="width: 100%">
            <el-option v-for="item in destinations" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialog = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { AdminDestinationRow, AdminTipRow } from '@zhilv/contracts';
import {
  createTip,
  fetchDestinations,
  fetchTipDetail,
  fetchTips,
  setTipTargets,
  updateTip,
} from '@/api/admin';

const tips = ref<AdminTipRow[]>([]);
const destinations = ref<AdminDestinationRow[]>([]);
const loading = ref(false);
const saving = ref(false);
const dialog = ref(false);
const editing = ref<AdminTipRow | null>(null);

const form = reactive({
  title: '',
  content: '',
  destinationIds: [] as number[],
});

async function load(): Promise<void> {
  loading.value = true;
  try {
    tips.value = await fetchTips();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  editing.value = null;
  form.title = '';
  form.content = '';
  form.destinationIds = [];
  dialog.value = true;
}

async function openEdit(row: AdminTipRow): Promise<void> {
  editing.value = row;
  form.title = row.title;
  form.content = row.content;
  dialog.value = true;
  try {
    const detail = await fetchTipDetail(row.id);
    form.destinationIds = detail.targets
      .filter((item) => item.targetType === 'destination')
      .map((item) => item.targetId);
  } catch {
    form.destinationIds = [];
  }
}

async function submit(): Promise<void> {
  if (!form.title.trim() || !form.content.trim()) {
    ElMessage.warning('标题与内容不能为空');
    return;
  }
  saving.value = true;
  try {
    const targets = form.destinationIds.map((id) => ({ targetType: 'destination' as const, targetId: id }));
    if (editing.value) {
      await updateTip(editing.value.id, { title: form.title, content: form.content });
      await setTipTargets(editing.value.id, targets);
    } else {
      await createTip({ title: form.title, content: form.content, targets });
    }
    ElMessage.success('已保存');
    dialog.value = false;
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    saving.value = false;
  }
}

async function toggle(row: AdminTipRow): Promise<void> {
  try {
    await updateTip(row.id, { status: row.status === 'online' ? 'offline' : 'online' });
    ElMessage.success('已更新');
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

onMounted(async () => {
  try {
    destinations.value = await fetchDestinations();
  } catch {
    destinations.value = [];
  }
  await load();
});
</script>

<style scoped>
.page__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.page__title {
  margin: 0 0 4px;
  font-size: 18px;
}

.page__desc {
  margin: 0;
  color: var(--zl-text-3);
  font-size: 12px;
}

.ellipsis {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12px;
  color: var(--zl-text-2);
}
</style>
