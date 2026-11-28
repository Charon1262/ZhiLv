<template>
  <div class="zl-page">
    <h1 class="zl-title">我的</h1>

    <!-- 注销冷静期提示（Q10） -->
    <section v-if="profile?.deactivation" class="zl-card banner">
      <p class="banner__title">账号注销冷静中</p>
      <p class="zl-muted">
        将于 {{ formatDate(profile.deactivation.dueAt) }} 删除个人数据，期间仅能撤销注销。
      </p>
      <van-button size="small" type="primary" plain :loading="busy" @click="onCancelDeactivate">
        撤销注销
      </van-button>
    </section>

    <section class="zl-card">
      <div class="profile">
        <div class="avatar">{{ (profile?.nickname ?? '未').slice(0, 1) }}</div>
        <div class="profile__main">
          <p class="name">{{ profile?.nickname ?? '加载中' }}</p>
          <p class="zl-muted">{{ profile?.phoneMasked || '未登录' }}</p>
        </div>
        <van-button v-if="profile" size="mini" plain type="primary" @click="openEdit">
          编辑
        </van-button>
      </div>

      <van-button
        v-if="!session.isLoggedIn"
        block
        type="primary"
        size="small"
        style="margin-top: var(--zl-space-4)"
        to="/login"
      >
        手机号登录
      </van-button>
    </section>

    <van-cell-group inset>
      <van-cell title="偏好设置" is-link :value="prefSummary" to="/preferences" />
      <van-cell title="我的收藏" is-link label="景点与行程统一收藏" to="/favorites" />
      <van-cell title="换绑手机号" is-link :value="profile?.phoneMasked" @click="openRebind" />
    </van-cell-group>

    <van-button
      v-if="session.isLoggedIn && !profile?.deactivation"
      block
      plain
      type="danger"
      style="margin-top: var(--zl-space-6)"
      @click="onDeactivate"
    >
      注销账号
    </van-button>
    <van-button
      v-if="session.isLoggedIn"
      block
      plain
      style="margin-top: var(--zl-space-3)"
      @click="onLogout"
    >
      退出登录
    </van-button>

    <!-- 编辑昵称 -->
    <van-popup v-model:show="editVisible" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">修改昵称</p>
        <van-field v-model="nicknameDraft" maxlength="20" placeholder="1–20 个字" clearable />
        <van-button block type="primary" :loading="busy" style="margin-top: 16px" @click="saveNickname">
          保存
        </van-button>
      </div>
    </van-popup>

    <!-- 换绑手机号 -->
    <van-popup v-model:show="rebindVisible" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">换绑手机号</p>
        <van-field v-model="newPhone" type="tel" maxlength="11" label="新手机号" placeholder="11 位手机号" />
        <van-field v-model="newCode" type="digit" maxlength="6" label="验证码" placeholder="测试码 123456" />
        <van-button block type="primary" :loading="busy" style="margin-top: 16px" @click="savePhone">
          确认换绑
        </van-button>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { showConfirmDialog, showToast } from 'vant';
import {
  cancelDeactivation,
  fetchPreferences,
  fetchProfile,
  rebindPhone,
  requestDeactivation,
  updateProfile,
} from '@/api/http';
import { useSessionStore } from '@/stores/session';
import type { Profile } from '@zhilv/contracts';

const router = useRouter();
const session = useSessionStore();

const profile = ref<Profile | null>(null);
const prefSummary = ref('');
const busy = ref(false);

const editVisible = ref(false);
const nicknameDraft = ref('');
const rebindVisible = ref(false);
const newPhone = ref('');
const newCode = ref('');

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false });
}

async function load(): Promise<void> {
  if (!session.isLoggedIn) return;
  try {
    profile.value = await fetchProfile();
  } catch (error) {
    showToast((error as Error).message);
  }
}

async function loadPrefs(): Promise<void> {
  if (!session.isLoggedIn) return;
  try {
    const prefs = await fetchPreferences();
    const count =
      prefs.prefTags.crowd.length +
      prefs.prefTags.interest.length +
      prefs.prefTags.pace.length;
    const t = prefs.travelerTemplate;
    prefSummary.value = `${count} 个标签 · ${t.adults + t.children + t.elders} 人`;
  } catch {
    prefSummary.value = '未设置';
  }
}

function openEdit(): void {
  nicknameDraft.value = profile.value?.nickname ?? '';
  editVisible.value = true;
}

async function saveNickname(): Promise<void> {
  const value = nicknameDraft.value.trim();
  if (!value) {
    showToast('昵称不能为空');
    return;
  }
  busy.value = true;
  try {
    profile.value = await updateProfile({ nickname: value });
    if (session.user && profile.value) {
      session.user = { ...session.user, nickname: profile.value.nickname };
    }
    editVisible.value = false;
    showToast('已保存');
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    busy.value = false;
  }
}

function openRebind(): void {
  newPhone.value = '';
  newCode.value = '';
  rebindVisible.value = true;
}

async function savePhone(): Promise<void> {
  if (!/^1[3-9]\d{9}$/.test(newPhone.value)) {
    showToast('手机号格式不正确');
    return;
  }
  busy.value = true;
  try {
    const result = await rebindPhone(newPhone.value, newCode.value);
    rebindVisible.value = false;
    showToast(`已换绑为 ${result.phoneMasked}`);
    await load();
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    busy.value = false;
  }
}

async function onDeactivate(): Promise<void> {
  try {
    await showConfirmDialog({
      title: '确认注销账号？',
      message: '注销后进入 7 天冷静期，期间可撤销；到期将删除手机号等个人数据。',
      confirmButtonText: '申请注销',
    });
  } catch {
    return;
  }
  busy.value = true;
  try {
    await requestDeactivation();
    showToast('已提交注销，7 天内可撤销');
    await load();
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    busy.value = false;
  }
}

async function onCancelDeactivate(): Promise<void> {
  busy.value = true;
  try {
    profile.value = await cancelDeactivation();
    showToast('已撤销注销');
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    busy.value = false;
  }
}

async function onLogout(): Promise<void> {
  await session.logout();
  profile.value = null;
  showToast('已退出登录');
  await router.replace('/home');
}

onMounted(async () => {
  await session.restore();
  await load();
  await loadPrefs();
});
</script>

<style scoped>
.profile {
  display: flex;
  align-items: center;
  gap: var(--zl-space-4);
}

.profile__main {
  flex: 1;
  min-width: 0;
}

.avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-weight: 600;
  font-size: var(--zl-font-lg);
}

.name {
  margin: 0 0 var(--zl-space-1);
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.banner {
  border-color: var(--zl-color-warning);
  background: #fffbeb;
}

.banner__title {
  margin: 0 0 var(--zl-space-1);
  color: var(--zl-color-warning);
  font-weight: 600;
}

.sheet {
  padding: var(--zl-space-5);
}

.sheet__title {
  margin: 0 0 var(--zl-space-4);
  font-weight: 600;
  text-align: center;
}
</style>
