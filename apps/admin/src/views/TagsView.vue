<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">标签与理由</h2>
        <p class="page__desc">
          标签决定生成器的偏好打分；推荐理由按「标签组合 → 固定短句」匹配，优先级高的先命中。
        </p>
      </div>
    </header>

    <el-tabs v-model="tab">
      <el-tab-pane label="标签" name="tags">
        <el-card shadow="never" class="toolbar">
          <el-select v-model="newTag.domain" style="width: 140px">
            <el-option v-for="item in domains" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-input v-model="newTag.name" placeholder="标签名，例如 亲子" style="width: 200px" maxlength="16" />
          <el-button type="primary" :loading="savingTag" @click="addTag">新增标签</el-button>
        </el-card>

        <div class="domains">
          <el-card v-for="item in domains" :key="item.value" shadow="never" class="domain">
            <template #header>
              <span class="domain__title">{{ item.label }}</span>
              <span class="domain__count">{{ grouped[item.value]?.length ?? 0 }} 个</span>
            </template>
            <div v-if="(grouped[item.value] ?? []).length === 0" class="empty">暂无标签</div>
            <div v-for="tag in grouped[item.value]" :key="tag.id" class="tag-row">
              <div class="tag-row__main">
                <span class="tag-row__name">{{ tag.name }}</span>
                <span class="tag-row__usage">{{ tag.usageCount }} 处引用</span>
              </div>
              <div class="tag-row__actions">
                <el-button link type="primary" @click="rename(tag)">改名</el-button>
                <el-button link type="danger" @click="removeTag(tag)">删除</el-button>
              </div>
            </div>
          </el-card>
        </div>
      </el-tab-pane>

      <el-tab-pane label="推荐理由" name="rules">
        <el-card shadow="never" class="toolbar">
          <el-button type="primary" @click="openCreateRule">新建理由</el-button>
          <span class="hint">组合里的标签必须已存在；改名标签会自动同步到这里。</span>
        </el-card>

        <el-card shadow="never">
          <el-table :data="rules" v-loading="loadingRules" size="small">
            <el-table-column prop="id" label="ID" width="64" />
            <el-table-column label="标签组合" min-width="240">
              <template #default="{ row }">
                <el-tag v-for="item in comboList(row)" :key="item" size="small" effect="plain" class="combo-tag">
                  {{ item }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="reasonText" label="理由文案" min-width="180" />
            <el-table-column prop="priority" label="优先级" width="90" />
            <el-table-column label="状态" width="90">
              <template #default="{ row }">
                <el-tag :type="row.status === 'active' ? 'success' : 'info'" size="small">
                  {{ row.status === 'active' ? '生效中' : '已停用' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="150">
              <template #default="{ row }">
                <el-button link type="primary" @click="editRule(row)">编辑</el-button>
                <el-button link type="danger" @click="removeRule(row)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="ruleDialog" :title="editingRule ? '编辑推荐理由' : '新建推荐理由'" width="560px">
      <el-form label-position="top" size="small">
        <el-form-item v-for="item in domains" :key="item.value" :label="item.label">
          <el-select v-model="ruleForm.domains[item.value]" multiple placeholder="不限制" style="width: 100%">
            <el-option
              v-for="tag in grouped[item.value] ?? []"
              :key="tag.id"
              :label="tag.name"
              :value="tag.name"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="理由文案">
          <el-input v-model="ruleForm.reasonText" maxlength="64" show-word-limit placeholder="例如：亲子友好的人文选择" />
        </el-form-item>
        <el-form-item label="优先级">
          <el-input-number v-model="ruleForm.priority" :min="0" :max="100" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ruleDialog = false">取消</el-button>
        <el-button type="primary" :loading="savingRule" @click="submitRule">保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { AdminReasonRuleRow, AdminTagRow } from '@zhilv/contracts';
import {
  createReasonRule,
  createTag,
  deleteReasonRule,
  deleteTag,
  fetchAdminTags,
  fetchReasonRules,
  updateReasonRule,
  updateTag,
} from '@/api/admin';

const route = useRoute();
// 支持 ?tab=rules 直达，便于从看板/文档跳转到理由规则
const tab = ref(route.query.tab === 'rules' ? 'rules' : 'tags');
const domains = [
  { value: 'crowd', label: '人群' },
  { value: 'interest', label: '兴趣' },
  { value: 'pace', label: '节奏' },
  { value: 'budget', label: '预算' },
];

const tags = ref<AdminTagRow[]>([]);
const rules = ref<AdminReasonRuleRow[]>([]);
const loadingRules = ref(false);
const savingTag = ref(false);
const newTag = reactive({ domain: 'crowd', name: '' });

const ruleDialog = ref(false);
const savingRule = ref(false);
const editingRule = ref<AdminReasonRuleRow | null>(null);
const ruleForm = reactive({
  domains: { crowd: [], interest: [], pace: [], budget: [] } as Record<string, string[]>,
  reasonText: '',
  priority: 10,
});

const grouped = computed(() => {
  const map: Record<string, AdminTagRow[]> = {};
  for (const tag of tags.value) {
    map[tag.domain] = map[tag.domain] ?? [];
    map[tag.domain].push(tag);
  }
  return map;
});

function domainText(domain: string): string {
  return domains.find((item) => item.value === domain)?.label ?? domain;
}

async function loadTags(): Promise<void> {
  try {
    tags.value = await fetchAdminTags();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

async function loadRules(): Promise<void> {
  loadingRules.value = true;
  try {
    rules.value = await fetchReasonRules();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    loadingRules.value = false;
  }
}

async function addTag(): Promise<void> {
  if (!newTag.name.trim()) {
    ElMessage.warning('请填写标签名');
    return;
  }
  savingTag.value = true;
  try {
    await createTag({ domain: newTag.domain, name: newTag.name.trim() });
    ElMessage.success('已新增');
    newTag.name = '';
    await loadTags();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    savingTag.value = false;
  }
}

async function rename(tag: AdminTagRow): Promise<void> {
  try {
    const result = await ElMessageBox.prompt('输入新的标签名', '改名', {
      inputValue: tag.name,
      inputValidator: (value: string) => (value.trim().length > 0 && value.length <= 16 ? true : '请输入 1-16 个字符'),
    });
    await updateTag(tag.id, { name: result.value.trim() });
    ElMessage.success('已改名，理由规则已同步');
    await loadTags();
    await loadRules();
  } catch (err) {
    if (err !== 'cancel' && err instanceof Error) ElMessage.error(err.message);
  }
}

async function removeTag(tag: AdminTagRow): Promise<void> {
  try {
    await ElMessageBox.confirm(
      tag.usageCount > 0
        ? `「${tag.name}」已被 ${tag.usageCount} 个内容引用，需要先解除引用。`
        : `删除「${tag.name}」？理由规则里引用它的组合会被同步清理。`,
      '确认删除',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await deleteTag(tag.id);
    ElMessage.success('已删除');
    await loadTags();
    await loadRules();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

/** 把 combo 渲染成「人群：亲子 / 兴趣：人文」这样的可读片段 */
function comboList(row: AdminReasonRuleRow): string[] {
  return Object.entries(row.combo ?? {})
    .filter(([, names]) => (names?.length ?? 0) > 0)
    .map(([domain, names]) => `${domainText(domain)}：${(names ?? []).join('/')}`);
}

function resetForm(): void {
  ruleForm.domains = { crowd: [], interest: [], pace: [], budget: [] };
  ruleForm.reasonText = '';
  ruleForm.priority = 10;
}

function openCreateRule(): void {
  editingRule.value = null;
  resetForm();
  ruleDialog.value = true;
}

function editRule(row: AdminReasonRuleRow): void {
  editingRule.value = row;
  resetForm();
  const combo = (row.combo ?? {}) as Record<string, string[]>;
  for (const domain of domains) {
    ruleForm.domains[domain.value] = combo[domain.value] ? [...combo[domain.value]] : [];
  }
  ruleForm.reasonText = row.reasonText;
  ruleForm.priority = row.priority;
  ruleDialog.value = true;
}

async function submitRule(): Promise<void> {
  if (!ruleForm.reasonText.trim()) {
    ElMessage.warning('请填写理由文案');
    return;
  }
  const combo: Record<string, string[]> = {};
  for (const domain of domains) {
    const names = ruleForm.domains[domain.value] ?? [];
    if (names.length > 0) combo[domain.value] = names;
  }
  if (Object.keys(combo).length === 0) {
    ElMessage.warning('至少选择一组标签');
    return;
  }

  savingRule.value = true;
  try {
    if (editingRule.value) {
      await updateReasonRule(editingRule.value.id, {
        combo,
        reasonText: ruleForm.reasonText.trim(),
        priority: ruleForm.priority,
      });
    } else {
      await createReasonRule({
        combo,
        reasonText: ruleForm.reasonText.trim(),
        priority: ruleForm.priority,
      });
    }
    ElMessage.success('已保存');
    ruleDialog.value = false;
    await loadRules();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    savingRule.value = false;
  }
}

async function removeRule(row: AdminReasonRuleRow): Promise<void> {
  try {
    await ElMessageBox.confirm(`删除理由「${row.reasonText}」？`, '确认删除', { type: 'warning' });
  } catch {
    return;
  }
  try {
    await deleteReasonRule(row.id);
    ElMessage.success('已删除');
    await loadRules();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

onMounted(async () => {
  await loadTags();
  await loadRules();
});
</script>

<style scoped>
.page__head {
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

.toolbar {
  margin-bottom: 12px;
}

.toolbar :deep(.el-card__body) {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}

.hint {
  font-size: 12px;
  color: var(--zl-text-3);
}

.domains {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.domain__title {
  font-weight: 600;
  font-size: 14px;
}

.domain__count {
  margin-left: 8px;
  font-size: 11px;
  color: var(--zl-text-3);
}

.tag-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 0;
  border-bottom: 1px dashed var(--zl-border);
}

.tag-row:last-child {
  border-bottom: none;
}

.tag-row__name {
  font-size: 13px;
}

.tag-row__usage {
  margin-left: 8px;
  font-size: 11px;
  color: var(--zl-text-3);
}

.combo-tag {
  margin-right: 4px;
}

.empty {
  color: var(--zl-text-3);
  font-size: 12px;
  padding: 6px 0;
}
</style>
