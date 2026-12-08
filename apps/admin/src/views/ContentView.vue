<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">内容库</h2>
        <p class="page__desc">维护城市内容与字段校准；被人工校准的字段会跳过三方同步（BR-05）。</p>
      </div>
      <div class="head-actions">
        <el-button :loading="geocoding" @click="doGeocode">补全坐标</el-button>
        <el-button @click="openIntroGenerate">AI 补全介绍</el-button>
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
      <!-- 介绍状态：直接筛主列表（后端按 introStatus 过滤；approved = 已有上线文案） -->
      <el-select
        v-model="filters.introStatus"
        placeholder="介绍状态"
        clearable
        style="width: 130px"
        @change="load"
      >
        <el-option label="已上线" value="approved" />
        <el-option label="待审" value="pending" />
        <el-option label="已驳回" value="rejected" />
        <el-option label="未生成" value="none" />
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
        <el-table-column label="介绍" min-width="240">
          <template #default="{ row }">
            <div v-if="row.intro" class="cell-intro">
              <el-tag size="small" type="success" effect="plain">已上线</el-tag>
              <span class="cell-intro__text">{{ truncateText(row.intro, 40) }}</span>
            </div>
            <div v-else-if="row.introStatus === 'pending' && row.introDraft" class="cell-intro">
              <el-tag size="small" type="warning" effect="plain">待审</el-tag>
              <span class="cell-intro__text">{{ truncateText(row.introDraft, 40) }}</span>
            </div>
            <div v-else-if="row.introStatus === 'rejected' && row.introDraft" class="cell-intro">
              <el-tag size="small" type="danger" effect="plain">已驳回</el-tag>
              <span class="cell-intro__text">{{ truncateText(row.introDraft, 40) }}</span>
            </div>
            <span v-else class="muted">—</span>
          </template>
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
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">校准</el-button>
            <el-button link type="primary" @click="openIntroReview">介绍审核</el-button>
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

    <el-dialog v-model="introDialog" title="AI 补全景点介绍" width="520px" top="8vh" @closed="onIntroDialogClosed">
      <el-form label-position="top" size="small">
        <el-form-item label="城市">
          <el-select v-model="introForm.destinationId" placeholder="选择要补全介绍的城市" style="width: 100%">
            <el-option v-for="item in destinations" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="生成条数（单次上限 50）">
          <el-input-number v-model="introForm.limit" :min="1" :max="50" :step="1" :precision="0" />
        </el-form-item>
        <el-form-item label="包含已有介绍的景点（重写时线上文案保留到新稿通过）">
          <el-switch v-model="introForm.includeApproved" />
        </el-form-item>
      </el-form>

      <div v-if="introTask.running" class="intro-progress">
        <el-progress :percentage="introTask.progress" :stroke-width="8" />
        <p class="intro-progress__text">
          {{ introTask.stage || '正在生成…' }}
          <span class="muted">共 {{ introTask.total }} 条，每 2 秒刷新一次进度</span>
        </p>
      </div>

      <template #footer>
        <el-button @click="introDialog = false">{{ introTask.running ? '后台继续，关闭窗口' : '取消' }}</el-button>
        <el-button type="primary" :loading="generating" :disabled="introTask.running" @click="submitIntroGenerate">
          开始生成
        </el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="introDrawer" title="景点介绍审核" size="520px">
      <div class="intro-review">
        <div class="intro-review__filters">
          <el-select v-model="introFilter.status" style="width: 120px" @change="reloadIntros">
            <el-option label="待审" value="pending" />
            <el-option label="已驳回" value="rejected" />
          </el-select>
          <el-select
            v-model="introFilter.destinationId"
            placeholder="全部城市"
            clearable
            style="width: 150px"
            @change="reloadIntros"
          >
            <el-option v-for="item in destinations" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
          <el-button :loading="introLoading" @click="reloadIntros">刷新</el-button>
        </div>

        <div v-loading="introLoading" class="intro-review__list">
          <el-empty v-if="introRows.length === 0" description="暂无待审介绍" />

          <div v-for="row in introRows" :key="row.poiId" class="intro-item">
            <div class="intro-item__head">
              <span class="intro-item__name">{{ row.name }}</span>
              <el-tag size="small" type="info" effect="plain">{{ typeText(row.poiType) }}</el-tag>
              <el-tag size="small" :type="introStatusType(row.introStatus)" effect="plain">
                {{ introStatusText(row.introStatus) }}
              </el-tag>
              <span class="muted">{{ row.destinationName }}</span>
            </div>

            <el-input
              v-model="introDrafts[row.poiId]"
              type="textarea"
              :rows="5"
              maxlength="400"
              show-word-limit
              placeholder="AI 草稿，可改写后再上线；通过时正文需 60–400 字"
            />

            <div v-if="row.intro" class="intro-item__online">
              <div class="intro-item__label">当前线上</div>
              <p class="intro-item__online-text">{{ row.intro }}</p>
            </div>

            <div v-if="row.generatedAt" class="intro-item__meta muted">
              生成于 {{ formatTime(row.generatedAt) }}
            </div>

            <div class="intro-item__actions">
              <el-button
                type="primary"
                size="small"
                :loading="reviewing.poiId === row.poiId && reviewing.action === 'approve'"
                :disabled="reviewing.poiId !== null && reviewing.poiId !== row.poiId"
                @click="approveIntro(row)"
              >
                通过并上线
              </el-button>
              <el-button
                size="small"
                :loading="reviewing.poiId === row.poiId && reviewing.action === 'reject'"
                :disabled="reviewing.poiId !== null && reviewing.poiId !== row.poiId"
                @click="rejectIntro(row)"
              >
                驳回
              </el-button>
            </div>
          </div>
        </div>

        <div v-if="introTotal > introPageSize" class="pager">
          <el-pagination
            v-model:current-page="introPage"
            :page-size="introPageSize"
            :total="introTotal"
            layout="total, prev, pager, next"
            @current-change="loadIntros"
          />
        </div>
      </div>
    </el-drawer>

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
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ErrorCode } from '@zhilv/contracts';
import { ApiError } from '@zhilv/api-client';
import type {
  AdminDestinationRow,
  AdminIntroFilter,
  AdminIntroRow,
  AdminPoiDetail,
  AdminPoiRow,
  ImportPreviewResult,
  IntroReviewInput,
  IntroStatus,
} from '@zhilv/contracts';
import {
  applyImport,
  calibrateField,
  fetchDestinations,
  fetchIntros,
  fetchPoiDetail,
  fetchPois,
  fetchTask,
  fillCoordinates,
  generateIntros,
  importTemplateCsv,
  previewImport,
  reviewIntro,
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

/** 审核抽屉只处理 pending / rejected（08 §9.2）；主列表的筛选取值更多，见 AdminIntroFilter */
type ReviewableIntroStatus = Exclude<IntroStatus, 'none'>;

const filters = reactive({
  destinationId: undefined as number | undefined,
  type: undefined as string | undefined,
  status: undefined as string | undefined,
  /** 主列表筛选：approved 表示已有上线文案（后端按 intro is not null 处理） */
  introStatus: undefined as AdminIntroFilter | undefined,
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
      introStatus: filters.introStatus,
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

/* ---------- 景点介绍：批量生成 ---------- */

/** 批量生成进度轮询间隔（设计 08 §6.4 约定 2s） */
const TASK_POLL_INTERVAL = 2_000;

const introDialog = ref(false);
const generating = ref(false);
const introForm = reactive({
  destinationId: undefined as number | undefined,
  limit: 20,
  includeApproved: false,
});
const introTask = reactive({
  taskId: 0,
  total: 0,
  running: false,
  progress: 0,
  stage: '',
});
let pollTimer: number | null = null;
let pollInFlight = false;
/** 轮询次数上限：50 条串行生成约数分钟，超过 10 分钟视为异常，避免永久轮询 */
const MAX_POLL_ROUNDS = 300;
let pollCount = 0;
/**
 * 连续几次轮询仍停在 0%：说明任务一直没被 worker 取走。
 * 常见原因是 worker 没启动，或 worker 还是旧镜像（不认 poi.intro.generate 任务，
 * 会把任务吞掉并让任务永远停在「排队中」）——这时必须给人一个明确提示，而不是干等 10 分钟。
 */
const STALL_ROUNDS_TO_WARN = 15;
let stallRounds = 0;
let stallWarned = false;

function openIntroGenerate(): void {
  // 默认沿用主列表已选城市，避免重复选择
  introForm.destinationId = filters.destinationId;
  introForm.limit = 20;
  introForm.includeApproved = false;
  introTask.taskId = 0;
  introTask.total = 0;
  introTask.running = false;
  introTask.progress = 0;
  introTask.stage = '';
  stallRounds = 0;
  stallWarned = false;
  stopPolling();
  introDialog.value = true;
}

/** 弹窗关闭（含手动关闭）时一定清掉定时器，避免后台空转 */
function onIntroDialogClosed(): void {
  stopPolling();
  introTask.running = false;
}

async function submitIntroGenerate(): Promise<void> {
  if (!introForm.destinationId) {
    ElMessage.warning('请选择城市');
    return;
  }
  generating.value = true;
  try {
    const accepted = await generateIntros({
      destinationId: introForm.destinationId,
      limit: introForm.limit,
      includeApproved: introForm.includeApproved,
    });
    // total=0：任务无活可干，taskId 为 0，不进入轮询
    if (accepted.total === 0) {
      ElMessage.warning('该城市没有待补介绍的点位');
      introDialog.value = false;
      return;
    }
    if (accepted.taskId <= 0) {
      // 理论上不应出现（total>0 必有任务），防御性处理，避免停在无轮询的假进行中
      ElMessage.warning('任务未创建成功，请稍后重试');
      return;
    }
    introTask.taskId = accepted.taskId;
    introTask.total = accepted.total;
    introTask.progress = 0;
    introTask.stage = '任务已受理，正在生成…';
    introTask.running = true;
    pollCount = 0;
    startPolling();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    generating.value = false;
  }
}

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void pollIntroTask();
  }, TASK_POLL_INTERVAL);
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function pollIntroTask(): Promise<void> {
  // 上一次请求还没回来就跳过这一轮，避免请求叠加
  if (pollInFlight || !introTask.running || introTask.taskId === 0) return;
  if (pollCount >= MAX_POLL_ROUNDS) {
    stopPolling();
    introTask.running = false;
    ElMessage.warning('生成耗时较长，已停止自动刷新；请稍后在「介绍审核」中查看结果');
    return;
  }
  pollCount += 1;
  pollInFlight = true;
  try {
    const state = await fetchTask(introTask.taskId);
    if (typeof state.progress === 'number') {
      introTask.progress = Math.min(100, Math.max(0, Math.round(state.progress)));
    }
    if (state.stage) introTask.stage = state.stage;

    // 一直停在 0%：任务没被 worker 取走，给一次明确提示（不中断轮询，worker 补上后仍会恢复）
    if (state.status === 'running' && introTask.progress === 0) {
      stallRounds += 1;
      if (!stallWarned && stallRounds >= STALL_ROUNDS_TO_WARN) {
        stallWarned = true;
        ElMessage.warning('任务已排队 30 秒仍未开始，请确认 worker 进程已启动且为最新版本');
      }
    } else {
      stallRounds = 0;
    }

    if (state.status === 'succeeded') {
      stopPolling();
      introTask.running = false;
      introTask.progress = 100;
      const generated = readGeneratedCount(state.result);
      ElMessage.success(`生成 ${generated ?? introTask.total} 条，待审核`);
      introDialog.value = false;
      await load();
    } else if (state.status === 'failed') {
      stopPolling();
      introTask.running = false;
      ElMessage.error(state.error?.message ?? '生成任务失败');
    } else if (state.status === 'cancelled') {
      stopPolling();
      introTask.running = false;
      ElMessage.warning('生成任务已取消');
    }
  } catch (err) {
    // 轮询本身失败：停止轮询并告知，任务仍在服务端跑完，结果可在审核抽屉查看
    stopPolling();
    introTask.running = false;
    ElMessage.error(`进度查询失败：${err instanceof Error ? err.message : '未知错误'}`);
  } finally {
    pollInFlight = false;
  }
}

/** TaskState.result 是 unknown，只按类型守卫读 generated，不用 any */
function readGeneratedCount(result: unknown): number | null {
  if (typeof result !== 'object' || result === null) return null;
  const generated = (result as Record<string, unknown>).generated;
  return typeof generated === 'number' && Number.isFinite(generated) ? generated : null;
}

/* ---------- 景点介绍：审核抽屉与列表预览 ---------- */

const introDrawer = ref(false);
const introRows = ref<AdminIntroRow[]>([]);
const introTotal = ref(0);
const introPage = ref(1);
const introPageSize = 20;
const introLoading = ref(false);
/** 每条草稿的可编辑副本，key 为 poiId */
const introDrafts = reactive<Record<number, string>>({});
const introFilter = reactive({
  status: 'pending' as ReviewableIntroStatus,
  destinationId: undefined as number | undefined,
});
const reviewing = reactive({
  poiId: null as number | null,
  action: null as 'approve' | 'reject' | null,
});

function openIntroReview(): void {
  // 主列表的筛选只决定抽屉初始状态；approved / none 不是审核态，退回待审
  introFilter.status = filters.introStatus === 'rejected' ? 'rejected' : 'pending';
  introFilter.destinationId = filters.destinationId;
  introDrawer.value = true;
  reloadIntros();
}

function reloadIntros(): void {
  introPage.value = 1;
  void loadIntros();
}

async function loadIntros(): Promise<void> {
  introLoading.value = true;
  try {
    const result = await fetchIntros({
      status: introFilter.status,
      destinationId: introFilter.destinationId,
      page: introPage.value,
      pageSize: introPageSize,
    });
    introRows.value = result.items;
    introTotal.value = result.total;
    for (const item of result.items) {
      introDrafts[item.poiId] = item.draft ?? item.intro ?? '';
    }
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    introLoading.value = false;
  }
}

async function approveIntro(row: AdminIntroRow): Promise<void> {
  const text = (introDrafts[row.poiId] ?? '').trim();
  const draft = (row.draft ?? '').trim();
  if (!text) {
    ElMessage.warning('介绍正文为空，无法上线');
    return;
  }
  // 契约：approve 携带 text 时必须 60–400 字；未改写则不带 text，用库中草稿
  if (text !== draft && (text.length < 60 || text.length > 400)) {
    ElMessage.warning('改写后的正文需 60–400 字');
    return;
  }
  try {
    await ElMessageBox.confirm(`「${row.name}」的介绍将立即在 C 端展示。`, '确认通过并上线', {
      type: 'warning',
    });
  } catch {
    return;
  }
  reviewing.poiId = row.poiId;
  reviewing.action = 'approve';
  try {
    const input: IntroReviewInput = { action: 'approve', expectedStatus: row.introStatus };
    if (text !== draft) input.text = text;
    await reviewIntro(row.poiId, input);
    ElMessage.success('已上线');
    await loadIntros();
    // 审核结果要立刻反映到主列表的「介绍」列与筛选结果
    await load();
  } catch (err) {
    handleReviewError(err);
  } finally {
    reviewing.poiId = null;
    reviewing.action = null;
  }
}

async function rejectIntro(row: AdminIntroRow): Promise<void> {
  try {
    await ElMessageBox.confirm(`驳回后「${row.name}」的草稿保留，可改写后再审。`, '确认驳回', {
      type: 'warning',
    });
  } catch {
    return;
  }
  reviewing.poiId = row.poiId;
  reviewing.action = 'reject';
  try {
    await reviewIntro(row.poiId, { action: 'reject', expectedStatus: row.introStatus });
    ElMessage.success('已驳回');
    await loadIntros();
    await load();
  } catch (err) {
    handleReviewError(err);
  } finally {
    reviewing.poiId = null;
    reviewing.action = null;
  }
}

function handleReviewError(err: unknown): void {
  // 14003 = 草稿状态已被他人改变，本地数据必然过期，提示后直接重拉
  if (errorCodeOf(err) === ErrorCode.IntroReviewConflict) {
    ElMessage.warning('该条已被其他人处理，已刷新');
    void loadIntros();
    return;
  }
  ElMessage.error(err instanceof Error ? err.message : '审核失败');
}

function errorCodeOf(err: unknown): number | null {
  if (err instanceof ApiError) return err.code;
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'number' ? code : null;
  }
  return null;
}

function truncateText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function introStatusText(status: IntroStatus): string {
  const map: Record<IntroStatus, string> = { none: '未生成', pending: '待审', rejected: '已驳回' };
  return map[status];
}

function introStatusType(status: IntroStatus): 'warning' | 'danger' | 'info' {
  if (status === 'pending') return 'warning';
  if (status === 'rejected') return 'danger';
  return 'info';
}

onUnmounted(() => {
  stopPolling();
});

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

/* 介绍列：状态标签 + 截断文案，一行放得下 */
.cell-intro {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.cell-intro__text {
  font-size: 12px;
  color: var(--zl-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.intro-progress {
  margin-top: 4px;
}

.intro-progress__text {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--zl-text-2);
}

.intro-review__filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.intro-item {
  padding: 12px;
  margin-bottom: 12px;
  border: 1px solid var(--zl-border);
  border-radius: 8px;
}

.intro-item__head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.intro-item__name {
  font-weight: 500;
}

.intro-item__online {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--zl-bg-page);
}

.intro-item__label {
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--zl-text-3);
}

.intro-item__online-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--zl-text-2);
  white-space: pre-wrap;
}

.intro-item__meta {
  margin-top: 6px;
}

.intro-item__actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
</style>
