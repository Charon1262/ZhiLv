<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">外链管理</h2>
        <p class="page__desc">
          维护点位的外部链接；检测失败会标记失效并记入供给健康度。一键补全只补「高德地图」地点页，
          官网/购票入口仍需手动维护（AI 不联网，猜出来的链接容易点错）。
        </p>
      </div>
      <div class="page__actions">
        <el-button :loading="filling" @click="onFill">一键补全高德外链</el-button>
        <el-button :loading="checking" @click="onCheck">批量检测</el-button>
        <el-button type="primary" @click="openCreate">新增外链</el-button>
      </div>
    </header>

    <el-card shadow="never" class="stats">
      <div class="stat">
        <span class="stat__label">总数</span>
        <span class="stat__value">{{ stats.total }}</span>
      </div>
      <div class="stat">
        <span class="stat__label">有效</span>
        <span class="stat__value stat__value--ok">{{ stats.valid }}</span>
      </div>
      <div class="stat">
        <span class="stat__label">失效</span>
        <span class="stat__value stat__value--bad">{{ stats.invalid }}</span>
      </div>
      <div class="stat">
        <span class="stat__label">未检测</span>
        <span class="stat__value">{{ stats.unknown }}</span>
      </div>
    </el-card>

    <el-card shadow="never">
      <el-table :data="links" v-loading="loading" size="small">
        <el-table-column prop="id" label="ID" width="64" />
        <el-table-column prop="poiName" label="点位" min-width="160" />
        <el-table-column prop="platform" label="平台" width="100" />
        <el-table-column label="链接" min-width="240">
          <template #default="{ row }">
            <a :href="row.url" target="_blank" rel="noreferrer" class="link">{{ row.url }}</a>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="90">
          <template #default="{ row }">{{ linkTypeText(row.linkType) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="最近检测" width="170">
          <template #default="{ row }">
            {{ row.lastCheckedAt ? new Date(row.lastCheckedAt).toLocaleString('zh-CN') : '—' }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialog" title="新增外链" width="480px">
      <el-form label-position="top" size="small">
        <el-form-item label="点位 ID">
          <el-input v-model.number="form.poiId" placeholder="例如 1" />
        </el-form-item>
        <el-form-item label="平台">
          <el-input v-model="form.platform" placeholder="例如 官网 / 携程" />
        </el-form-item>
        <el-form-item label="链接地址">
          <el-input v-model="form.url" placeholder="https://…" />
        </el-form-item>
        <el-form-item label="类型">
          <el-select v-model="form.linkType" style="width: 100%">
            <el-option label="订票" value="booking" />
            <el-option label="信息" value="info" />
            <el-option label="点评" value="review" />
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
import { ElMessage, ElMessageBox } from 'element-plus';
import type { AdminLinkRow, LinkStats } from '@zhilv/contracts';
import {
  checkLinks,
  createLink,
  deleteLink,
  fetchLinkStats,
  fetchLinks,
  fillAmapLinks,
} from '@/api/admin';

const links = ref<AdminLinkRow[]>([]);
const stats = ref<LinkStats>({ total: 0, valid: 0, invalid: 0, unknown: 0 });
const loading = ref(false);
const checking = ref(false);
const filling = ref(false);
const saving = ref(false);
const dialog = ref(false);

const form = reactive({
  poiId: undefined as number | undefined,
  platform: '',
  url: '',
  linkType: 'info',
});

function linkTypeText(type: string): string {
  const map: Record<string, string> = { booking: '订票', info: '信息', review: '点评' };
  return map[type] ?? type;
}

function statusText(status: string): string {
  const map: Record<string, string> = { valid: '有效', invalid: '失效', unknown: '未检测' };
  return map[status] ?? status;
}

function statusType(status: string): 'success' | 'danger' | 'info' {
  if (status === 'valid') return 'success';
  if (status === 'invalid') return 'danger';
  return 'info';
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const [list, stat] = await Promise.all([fetchLinks(), fetchLinkStats()]);
    links.value = list;
    stats.value = stat;
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  form.poiId = undefined;
  form.platform = '';
  form.url = '';
  form.linkType = 'info';
  dialog.value = true;
}

async function submit(): Promise<void> {
  if (!form.poiId || !form.platform.trim() || !form.url.trim()) {
    ElMessage.warning('请完整填写点位、平台与链接');
    return;
  }
  saving.value = true;
  try {
    await createLink({
      poiId: form.poiId,
      platform: form.platform.trim(),
      url: form.url.trim(),
      linkType: form.linkType,
    });
    ElMessage.success('已保存');
    dialog.value = false;
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    saving.value = false;
  }
}

/**
 * 一键补全「高德地图」地点页外链。
 * 只补可确定性推导的链接（高德 POI 详情页），写入后立刻做一次有效性检测；
 * 每次最多处理 50 个点位，没补完可以再点一次（scanned 为 0 说明已经补完）。
 */
async function onFill(): Promise<void> {
  filling.value = true;
  try {
    const result = await fillAmapLinks();
    if (result.scanned === 0) {
      ElMessage.success('已经没有缺高德外链的点位了');
    } else {
      const rest = result.scanned - result.added;
      ElMessage.success(
        `扫描 ${result.scanned} 个点位：补上 ${result.added} 条（有效 ${result.valid}，失效 ${result.invalid}），未命中 ${result.missed.length}` +
          (rest > 0 ? `，还有 ${rest} 条未处理，可再点一次` : ''),
      );
    }
    if (result.aborted) ElMessage.warning(result.aborted);
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    filling.value = false;
  }
}

async function onCheck(): Promise<void> {
  checking.value = true;
  try {
    const result = await checkLinks();
    ElMessage.success(`检测 ${result.checked} 条：有效 ${result.valid}，失效 ${result.invalid}`);
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    checking.value = false;
  }
}

async function remove(row: AdminLinkRow): Promise<void> {
  try {
    await ElMessageBox.confirm(`删除「${row.poiName} · ${row.platform}」的外链？`, '确认删除', { type: 'warning' });
  } catch {
    return;
  }
  try {
    await deleteLink(row.id);
    ElMessage.success('已删除');
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

onMounted(load);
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

.page__actions {
  display: flex;
  gap: 8px;
}

.stats {
  margin-bottom: 12px;
}

.stats :deep(.el-card__body) {
  display: flex;
  gap: 40px;
}

.stat {
  display: flex;
  flex-direction: column;
}

.stat__label {
  font-size: 12px;
  color: var(--zl-text-3);
}

.stat__value {
  font-size: 20px;
  font-weight: 600;
}

.stat__value--ok {
  color: var(--zl-color-primary);
}

.stat__value--bad {
  color: var(--zl-color-danger);
}

.link {
  color: var(--zl-color-primary);
  text-decoration: none;
  word-break: break-all;
}
</style>
