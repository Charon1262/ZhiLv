<template>
  <section class="page">
    <header class="page__head">
      <div>
        <h2 class="page__title">账号与日志</h2>
        <p class="page__desc">游客账号治理与后台操作审计；日志只记操作，不承载业务变更。</p>
      </div>
    </header>

    <el-tabs v-model="tab">
      <el-tab-pane label="游客账号" name="users">
        <el-card shadow="never" class="filters">
          <el-input
            v-model="userFilters.keyword"
            placeholder="昵称搜索"
            clearable
            style="width: 200px"
            @keyup.enter="loadUsers"
          />
          <el-select v-model="userFilters.status" placeholder="全部状态" clearable style="width: 140px">
            <el-option label="正常" value="active" />
            <el-option label="已停用" value="disabled" />
            <el-option label="注销中" value="deactivated" />
          </el-select>
          <el-button type="primary" :loading="usersLoading" @click="loadUsers">查询</el-button>
        </el-card>

        <el-card shadow="never">
          <el-table :data="users" v-loading="usersLoading" size="small">
            <el-table-column prop="id" label="ID" width="70" />
            <el-table-column prop="nickname" label="昵称" min-width="140" />
            <el-table-column label="手机号" width="140">
              <template #default="{ row }">{{ row.phoneMasked ?? '—' }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="行程数" width="90">
              <template #default="{ row }">{{ row.tripCount }}</template>
            </el-table-column>
            <el-table-column label="注册时间" width="170">
              <template #default="{ row }">{{ new Date(row.createdAt).toLocaleString('zh-CN') }}</template>
            </el-table-column>
            <el-table-column label="最近登录" width="170">
              <template #default="{ row }">
                {{ row.lastActiveAt ? new Date(row.lastActiveAt).toLocaleString('zh-CN') : '—' }}
              </template>
            </el-table-column>
            <el-table-column label="操作" width="100">
              <template #default="{ row }">
                <el-button
                  v-if="row.status === 'active'"
                  link
                  type="danger"
                  @click="toggleUser(row, 'disable')"
                >
                  停用
                </el-button>
                <el-button
                  v-else-if="row.status === 'disabled'"
                  link
                  type="success"
                  @click="toggleUser(row, 'enable')"
                >
                  解封
                </el-button>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
          </el-table>
          <div class="pager">
            <el-pagination
              v-model:current-page="userPage"
              :page-size="pageSize"
              :total="userTotal"
              layout="total, prev, pager, next"
              @current-change="loadUsers"
            />
          </div>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="操作日志" name="logs">
        <el-card shadow="never" class="filters">
          <el-select v-model="logFilters.actorType" placeholder="全部操作者" clearable style="width: 150px">
            <el-option label="后台账号" value="admin" />
            <el-option label="游客" value="user" />
            <el-option label="系统" value="system" />
          </el-select>
          <el-input v-model="logFilters.action" placeholder="动作，例如 poi.calibrate" clearable style="width: 220px" />
          <el-select v-model="logFilters.result" placeholder="全部结果" clearable style="width: 130px">
            <el-option label="成功" value="success" />
            <el-option label="失败" value="fail" />
          </el-select>
          <el-button type="primary" :loading="logsLoading" @click="loadLogs">查询</el-button>
        </el-card>

        <el-card shadow="never">
          <el-table :data="logs" v-loading="logsLoading" size="small">
            <el-table-column label="时间" width="170">
              <template #default="{ row }">{{ new Date(row.createdAt).toLocaleString('zh-CN') }}</template>
            </el-table-column>
            <el-table-column label="操作者" width="140">
              <template #default="{ row }">
                {{ row.actorName ?? '—' }}
                <el-tag size="small" type="info" effect="plain">{{ actorText(row.actorType) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="action" label="动作" min-width="170" />
            <el-table-column label="对象" width="150">
              <template #default="{ row }">
                {{ row.targetType ?? '—' }}{{ row.targetId ? ` #${row.targetId}` : '' }}
              </template>
            </el-table-column>
            <el-table-column label="结果" width="90">
              <template #default="{ row }">
                <el-tag :type="row.result === 'success' ? 'success' : 'danger'" size="small">
                  {{ row.result === 'success' ? '成功' : '失败' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="详情" min-width="200">
              <template #default="{ row }">
                <span class="detail">{{ detailText(row.detail) }}</span>
              </template>
            </el-table-column>
          </el-table>
          <div class="pager">
            <el-pagination
              v-model:current-page="logPage"
              :page-size="pageSize"
              :total="logTotal"
              layout="total, prev, pager, next"
              @current-change="loadLogs"
            />
          </div>
        </el-card>
      </el-tab-pane>
    </el-tabs>
  </section>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { AdminUserRow, AuditLogRow } from '@zhilv/contracts';
import { fetchAuditLogs, fetchUsers, setUserStatus } from '@/api/admin';

const tab = ref('users');
const pageSize = 20;

const users = ref<AdminUserRow[]>([]);
const userTotal = ref(0);
const userPage = ref(1);
const usersLoading = ref(false);
const userFilters = reactive({ keyword: '', status: undefined as string | undefined });

const logs = ref<AuditLogRow[]>([]);
const logTotal = ref(0);
const logPage = ref(1);
const logsLoading = ref(false);
const logFilters = reactive({
  actorType: undefined as string | undefined,
  action: '',
  result: undefined as string | undefined,
});

function statusText(status: string): string {
  const map: Record<string, string> = { active: '正常', disabled: '已停用', deactivated: '注销中' };
  return map[status] ?? status;
}

function statusType(status: string): 'success' | 'danger' | 'warning' | 'info' {
  if (status === 'active') return 'success';
  if (status === 'disabled') return 'danger';
  if (status === 'deactivated') return 'warning';
  return 'info';
}

function actorText(type: string): string {
  const map: Record<string, string> = { admin: '后台', user: '游客', system: '系统' };
  return map[type] ?? type;
}

function detailText(detail: Record<string, unknown>): string {
  const keys = Object.keys(detail ?? {});
  if (keys.length === 0) return '—';
  return keys.map((key) => `${key}=${String(detail[key])}`).join('，');
}

async function loadUsers(): Promise<void> {
  usersLoading.value = true;
  try {
    const result = await fetchUsers({
      keyword: userFilters.keyword || undefined,
      status: userFilters.status,
      page: userPage.value,
      pageSize,
    });
    users.value = result.items;
    userTotal.value = result.total;
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    usersLoading.value = false;
  }
}

async function loadLogs(): Promise<void> {
  logsLoading.value = true;
  try {
    const result = await fetchAuditLogs({
      actorType: logFilters.actorType,
      action: logFilters.action || undefined,
      result: logFilters.result,
      page: logPage.value,
      pageSize,
    });
    logs.value = result.items;
    logTotal.value = result.total;
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    logsLoading.value = false;
  }
}

async function toggleUser(row: AdminUserRow, action: 'disable' | 'enable'): Promise<void> {
  try {
    await ElMessageBox.confirm(
      action === 'disable'
        ? `停用「${row.nickname}」后该账号将无法登录，已登录会话会被强制下线。`
        : `解封「${row.nickname}」？`,
      action === 'disable' ? '确认停用' : '确认解封',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await setUserStatus(row.id, action);
    ElMessage.success('已更新');
    await loadUsers();
  } catch (err) {
    ElMessage.error((err as Error).message);
  }
}

watch(tab, (value) => {
  if (value === 'logs' && logs.value.length === 0) void loadLogs();
});

onMounted(async () => {
  await loadUsers();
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

.filters {
  margin-bottom: 12px;
}

.filters :deep(.el-card__body) {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.muted {
  color: var(--zl-text-3);
  font-size: 12px;
}

.detail {
  font-size: 11px;
  color: var(--zl-text-3);
  word-break: break-all;
}
</style>
