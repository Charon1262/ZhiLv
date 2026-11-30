<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">内容库</h2>
        <p class="page__desc">维护城市内容与字段校准；被人工校准的字段会跳过三方同步（BR-05）。</p>
      </div>
      <div class="head-actions">
        <el-button :loading="geocoding" @click="doGeocode">补全坐标</el-button>
        <el-button @click="openImport">批量导入</el-button>
        <el-button :loading="syncing" @click="onSync">触发同步</el-button>
      </div>
    </header>

    <el-card shadow="never" class="filters">
      <el-select v-model="filters.destinationId" placeholder="全部城市" clearable style="width: 160px">
        <el-option v-for="item in destinations" :key="item.id" :label="item.name" :value="item.id" />
      </el-select>
      <el-select v-model="filters.type" placeholder="全部类型" clearable style="width: 130px">
        <el-option label="景点" value="sight" />
        <el-option label="餐饮" value="food" />
        <el-option label="住宿" value="stay" />
      </el-select>
      <el-select v-model="filters.status" placeholder="全部状态" clearable style="width: 130px">
        <el-option label="已上架" value="visible" />
        <el-option label="已下架" value="offline" />
      </el-select>
      <el-input
        v-model="filters.keyword"
        placeholder="搜索名称"
        clearable
        style="width: 200px"
        @keyup.enter="load"
      />
      <el-button type="primary" :loading="loading" @click="load">查询</el-button>
    </el-card>

    <el-card shadow="never">
      <el-table :data="rows" v-loading="loading" size="small" style="width: 100%">
        <el-table-column prop="id" label="ID" width="64" />
        <el-table-column label="名称" min-width="200">
          <template #default="{ row }">
            <div class="cell-name">{{ row.name }}</div>
            <div class="cell-tags">
              <el-tag v-for="tag in row.tags" :key="tag" size="small" type="info" effect="plain">{{ tag }}</el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="destinationName" label="城市" width="90" />
        <el-table-column label="类型" width="80">
          <template #default="{ row }">{{ typeText(row.poiType) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="row.status === 'visible' ? 'success' : 'info'" size="small">
              {{ row.status === 'visible' ? '已上架' : '已下架' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="开放时间" width="150">
          <template #default="{ row }">{{ row.openHours ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="校准" width="120">
          <template #default="{ row }">
            <el-tag v-if="row.calibratedFields.length > 0" size="small" type="warning">
              {{ row.calibratedFields.length }} 个字段
            </el-tag>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="待处理" width="80">
          <template #default="{ row }">
            <el-badge v-if="row.openIssues > 0" :value="row.openIssues" type="warning" />
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">校准</el-button>
            <el-button
              link
              :type="row.status === 'visible' ? 'danger' : 'success'"
              @click="toggleStatus(row)"
            >
              {{ row.status === 'visible' ? '下架' : '上架' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="total"
          layout="total, prev, pager, next"
          @current-change="load"
        />
      </div>
    </el-card>

    <el-dialog v-model="importDialog" title="批量导入内容" width="880px" top="6vh">
      <div class="import">
        <el-alert type="info" :closable="false" show-icon class="import__tip">
          用 Excel 整理后另存为 CSV 再粘贴到这里。必需列：城市、类型、名称；类型填
          <b>景点 / 餐饮 / 住宿</b>；多个标签用 <code>|</code> 分隔。
          <el-button link type="primary" @click="fillTemplate">填充示例</el-button>
        </el-alert>

        <div class="import__actions">
          <el-upload :show-file-list="false" accept=".csv,text/csv" :before-upload="readFile">
            <el-button size="small">选择 CSV 文件</el-button>
          </el-upload>
          <el-checkbox v-model="importUpdate">同城同名内容覆盖更新（不勾选则跳过）</el-checkbox>
          <el-button size="small" type="primary" :loading="previewing" :disabled="!importCsv.trim()" @click="doPreview">
            解析预览
          </el-button>
        </div>

        <el-input
          v-model="importCsv"
          type="textarea"
          :rows="8"
          placeholder="城市,类型,名称,地址,开放时间,建议时长,人均价格,标签,封面图,状态,纬度,经度"
        />

        <template v-if="preview">
          <div class="import__summary">
            共 {{ preview.total }} 行 · 可导入 <b class="ok">{{ preview.valid }}</b> · 有问题
            <b class="bad">{{ preview.invalid }}</b>
            <span v-if="preview.unknownCities.length" class="warn">
              · 未开通城市：{{ preview.unknownCities.join('、') }}
            </span>
            <span v-if="preview.unknownTags.length" class="warn">
              · 未知标签（将被忽略）：{{ preview.unknownTags.join('、') }}
            </span>
          </div>

          <el-table :data="preview.rows" size="small" max-height="320" class="import__table">
            <el-table-column prop="line" label="行" width="56" />
            <el-table-column prop="city" label="城市" width="80" />
            <el-table-column label="类型" width="72">
              <template #default="{ row }">{{ typeText(row.poiType) || row.poiType }}</template>
            </el-table-column>
            <el-table-column prop="name" label="名称" min-width="150" />
            <el-table-column label="标签" min-width="120">
              <template #default="{ row }">{{ row.tags.join(' / ') || '—' }}</template>
            </el-table-column>
            <el-table-column label="动作" width="90">
              <template #default="{ row }">
                <el-tag :type="actionType(row.action)" size="small">{{ actionText(row.action) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="校验" min-width="180">
              <template #default="{ row }">
                <span v-if="row.errors.length === 0" class="ok">通过</span>
                <span v-else class="bad">{{ row.errors.join('；') }}</span>
              </template>
            </el-table-column>
          </el-table>
        </template>
      </div>

      <template #footer>
        <el-button @click="importDialog = false">取消</el-button>
        <el-button
          type="primary"
          :loading="importing"
          :disabled="importableCount === 0"
          @click="doImport"
        >
          导入 {{ importableCount }} 条
        </el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="drawer" title="内容详情与字段校准" size="520px">
      <div v-if="detail" class="detail">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="名称">{{ detail.name }}</el-descriptions-item>
          <el-descriptions-item label="城市">{{ detail.destinationName }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            {{ detail.status === 'visible' ? '已上架' : '已下架' }}
          </el-descriptions-item>
          <el-descriptions-item label="最近同步">
            {{ detail.lastSyncedAt ? formatTime(detail.lastSyncedAt) : '—' }}
          </el-descriptions-item>
        </el-descriptions>

        <h3 class="detail__title">字段校准</h3>
        <p class="detail__hint">
          留空表示未校准（跟随三方）；保存后写入人工值，撤销则回退到第三方值。
        </p>

        <el-form label-position="top" size="small">
          <el-form-item v-for="field in fieldMeta" :key="field.key" :label="field.label">
            <div class="field">
              <el-input v-model="draft[field.key]" :placeholder="sourceOf(field.key) ?? '未设置'" />
              <el-button size="small" :loading="saving === field.key" @click="save(field.key)">保存</el-button>
              <el-button
                v-if="isCalibrated(field.key)"
                size="small"
                type="danger"
                plain
                @click="undo(field.key)"
              >
                撤销
              </el-button>
            </div>
            <div class="field__meta">
              第三方值：{{ sourceOf(field.key) ?? '—' }}
              <el-tag v-if="isCalibrated(field.key)" size="small" type="warning" effect="plain">已校准</el-tag>
            </div>
          </el-form-item>
        </el-form>

        <template v-if="detail.issues.length > 0">
          <h3 class="detail__title">待处理项</h3>
          <div v-for="issue in detail.issues" :key="issue.id" class="issue">
            <el-tag size="small" :type="issue.status === 'open' ? 'warning' : 'info'">
              {{ issue.status === 'open' ? '待处理' : '已处理' }}
            </el-tag>
            <span>{{ issue.issueType }}</span>
            <span class="muted">{{ issue.detail ?? '' }}</span>
          </div>
        </template>
      </div>
    </el-drawer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  AdminDestinationRow,
  AdminPoiDetail,
  AdminPoiRow,
  ImportPreviewResult,
} from '@zhilv/contracts';
import {
  applyImport,
  calibrateField,
  fetchDestinations,
  fetchPoiDetail,
  fetchPois,
  fillCoordinates,
  importTemplateCsv,
  previewImport,
  runSync,
  setPoiStatus,
} from '@/api/admin';

const destinations = ref<AdminDestinationRow[]>([]);
const rows = ref<AdminPoiRow[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const loading = ref(false);
const syncing = ref(false);

const filters = reactive({
  destinationId: undefined as number | undefined,
  type: undefined as string | undefined,
  status: undefined as string | undefined,
  keyword: '',
});

const drawer = ref(false);
const detail = ref<AdminPoiDetail | null>(null);
const draft = reactive<Record<string, string>>({});
const saving = ref('');

/* ---------- 坐标补全 ---------- */
const geocoding = ref(false);

/** 按地址批量补坐标；补全后行程里的交通耗时才按实际距离计算 */
async function doGeocode(): Promise<void> {
  geocoding.value = true;
  try {
    const result = await fillCoordinates();
    if (!result.configured) {
      ElMessage.warning('未配置 AMAP_KEY，无法补全坐标');
      return;
    }
    if (result.total === 0) {
      ElMessage.success('所有点位都已有坐标');
      return;
    }
    ElMessage.success(
      `处理 ${result.total} 条：成功 ${result.filled}，未匹配 ${result.skipped}` +
        (result.skipped > 0 ? '（地址不够具体，建议手工补或导入时带经纬度）' : ''),
    );
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    geocoding.value = false;
  }
}

/* ---------- 批量导入 ---------- */
const importDialog = ref(false);
const importCsv = ref('');
const importUpdate = ref(false);
const previewing = ref(false);
const importing = ref(false);
const preview = ref<ImportPreviewResult | null>(null);

function openImport(): void {
  importDialog.value = true;
  importCsv.value = '';
  preview.value = null;
  importUpdate.value = false;
}

function fillTemplate(): void {
  importCsv.value = importTemplateCsv();
  preview.value = null;
}

/** 读 CSV 文件到文本框，统一按 UTF-8 解码 */
function readFile(file: File): boolean {
  const reader = new FileReader();
  reader.onload = () => {
    importCsv.value = String(reader.result ?? '');
    preview.value = null;
  };
  reader.readAsText(file, 'utf-8');
  return false;
}

async function doPreview(): Promise<void> {
  previewing.value = true;
  try {
    preview.value = await previewImport(importCsv.value, importUpdate.value);
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    previewing.value = false;
  }
}

async function doImport(): Promise<void> {
  importing.value = true;
  try {
    const result = await applyImport(importCsv.value, importUpdate.value);
    ElMessage.success(
      `导入完成：新增 ${result.created}，更新 ${result.updated}，跳过 ${result.skipped}，失败 ${result.failed}`,
    );
    importDialog.value = false;
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    importing.value = false;
  }
}

/** 实际会写入的行数（跳过的不算，避免按钮数字与实际结果不符） */
const importableCount = computed(
  () => preview.value?.rows.filter((row) => row.errors.length === 0 && row.action !== 'skip').length ?? 0,
);

function actionText(action: string): string {
  return action === 'create' ? '新增' : action === 'update' ? '更新' : '跳过';
}

function actionType(action: string): 'success' | 'warning' | 'info' {
  return action === 'create' ? 'success' : action === 'update' ? 'warning' : 'info';
}

const fieldMeta = [
  { key: 'name', label: '名称' },
  { key: 'address', label: '地址' },
  { key: 'open_hours', label: '开放时间' },
  { key: 'suggested_minutes', label: '建议时长（分钟）' },
  { key: 'avg_cost', label: '人均价格' },
  { key: 'cover_url', label: '封面图地址' },
];

function typeText(type: string): string {
  const map: Record<string, string> = { sight: '景点', food: '餐饮', stay: '住宿' };
  return map[type] ?? type;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN');
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const result = await fetchPois({
      destinationId: filters.destinationId,
      type: filters.type,
      status: filters.status,
      keyword: filters.keyword || undefined,
      page: page.value,
      pageSize,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    loading.value = false;
  }
}

async function openDetail(id: number): Promise<void> {
  drawer.value = true;
  detail.value = null;
  try {
    const data = await fetchPoiDetail(id);
    detail.value = data;
    for (const meta of fieldMeta) {
      const source = data.sources.find((item) => item.field === meta.key);
      draft[meta.key] = source?.manualValue ?? '';
    }
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

function sourceOf(field: string): string | null {
  const source = detail.value?.sources.find((item) => item.field === field);
  return source?.sourceValue ?? null;
}

function isCalibrated(field: string): boolean {
  const source = detail.value?.sources.find((item) => item.field === field);
  return Boolean(source?.manualValue);
}

async function save(field: string): Promise<void> {
  if (!detail.value) return;
  saving.value = field;
  try {
    const value = draft[field]?.trim() ?? '';
    await calibrateField(detail.value.id, field, value === '' ? null : value);
    ElMessage.success('已保存');
    await openDetail(detail.value.id);
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    saving.value = '';
  }
}

async function undo(field: string): Promise<void> {
  if (!detail.value) return;
  try {
    await calibrateField(detail.value.id, field, null);
    ElMessage.success('已撤销校准');
    await openDetail(detail.value.id);
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

async function toggleStatus(row: AdminPoiRow): Promise<void> {
  const action = row.status === 'visible' ? 'offline' : 'online';
  try {
    await ElMessageBox.confirm(
      action === 'offline' ? `下架「${row.name}」后 C 端将看不到该内容。` : `重新上架「${row.name}」？`,
      action === 'offline' ? '确认下架' : '确认上架',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await setPoiStatus(row.id, action);
    ElMessage.success('已更新');
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

async function onSync(): Promise<void> {
  syncing.value = true;
  try {
    const result = await runSync();
    ElMessage.success(`同步完成：更新 ${result.updated}，跳过 ${result.skipped}`);
    await load();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    syncing.value = false;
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
.head-actions {
  display: flex;
  gap: 8px;
}

.import__tip {
  margin-bottom: 10px;
}

.import__tip code {
  padding: 1px 4px;
  border-radius: 3px;
  background: #f1f5f9;
}

.import__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.import__summary {
  margin: 10px 0 8px;
  font-size: 12px;
  color: var(--zl-text-2);
}

.import__summary .ok,
.import .ok {
  color: #16a34a;
}

.import__summary .bad,
.import .bad {
  color: var(--zl-color-danger);
}

.import__summary .warn {
  color: #b45309;
}

.import__table {
  border: 1px solid var(--zl-border);
  border-radius: 8px;
}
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

.filters {
  margin-bottom: 12px;
}

.filters :deep(.el-card__body) {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}

.cell-name {
  font-weight: 500;
}

.cell-tags {
  display: flex;
  gap: 4px;
  margin-top: 2px;
}

.muted {
  color: var(--zl-text-3);
  font-size: 12px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.detail__title {
  margin: 18px 0 6px;
  font-size: 14px;
}

.detail__hint {
  margin: 0 0 10px;
  color: var(--zl-text-3);
  font-size: 12px;
}

.field {
  display: flex;
  gap: 8px;
  width: 100%;
}

.field__meta {
  margin-top: 2px;
  font-size: 11px;
  color: var(--zl-text-3);
  display: flex;
  gap: 6px;
  align-items: center;
}

.issue {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  padding: 4px 0;
}
</style>
