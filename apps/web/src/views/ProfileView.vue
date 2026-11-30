<template>
  <div class="zl-page">
    <header class="appbar">
      <h1 class="appbar__title">我的</h1>
    </header>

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
        <div class="avatar">
          <img v-if="profile?.avatarUrl" :src="profile.avatarUrl" alt="头像" class="avatar__img" />
          <template v-else>{{ (profile?.nickname ?? '未').slice(0, 1) }}</template>
        </div>
        <div class="profile__main">
          <p class="name">{{ profile?.nickname ?? '加载中' }}</p>
          <p class="zl-muted">
            {{ profile?.phoneMasked || '未登录' }}{{ profile ? ' · 手机号已登录' : '' }}
          </p>
        </div>
        <span v-if="profile" class="badge">普通游客</span>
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

    <section class="zl-card menu">
      <div class="list-item" @click="openEdit">
        <div class="grow">
          <p class="list-item__title">个人信息</p>
          <p class="list-item__sub">昵称、头像、手机号换绑</p>
        </div>
        <van-icon name="arrow" size="13" />
      </div>
      <router-link to="/preferences" class="list-item">
        <div class="grow">
          <p class="list-item__title">偏好预设</p>
          <p class="list-item__sub">{{ prefSummary }}</p>
        </div>
        <van-icon name="arrow" size="13" />
      </router-link>
      <router-link to="/favorites" class="list-item">
        <div class="grow">
          <p class="list-item__title">我的收藏</p>
          <p class="list-item__sub">景点与行程统一收藏</p>
        </div>
        <van-icon name="arrow" size="13" />
      </router-link>
    </section>

    <section v-if="session.isLoggedIn" class="zl-card menu">
      <div v-if="!profile?.deactivation" class="list-item" @click="onDeactivate">
        <div class="grow">
          <p class="list-item__title list-item__title--danger">注销账号</p>
          <p class="list-item__sub">7 天冷静期，可随时撤销</p>
        </div>
        <van-icon name="arrow" size="13" />
      </div>
      <div class="list-item" @click="onLogout">
        <div class="grow">
          <p class="list-item__title">退出登录</p>
        </div>
        <van-icon name="arrow" size="13" />
      </div>
    </section>


    <!-- 个人信息（头像 + 昵称 + 换绑入口） -->
    <van-popup v-model:show="editVisible" position="bottom" round>
      <div class="sheet">
        <p class="sheet__title">个人信息</p>

        <div class="avatar-edit">
          <span class="avatar-edit__preview">
            <img v-if="avatarPreview || profile?.avatarUrl" :src="avatarPreview || profile?.avatarUrl || ''" alt="头像" />
            <template v-else>{{ (profile?.nickname ?? '未').slice(0, 1) }}</template>
          </span>
          <div class="avatar-edit__body">
            <p class="avatar-edit__label">头像</p>
            <p class="avatar-edit__hint">支持 JPG / PNG / WebP，会自动压缩到 512px</p>
            <div class="avatar-edit__actions">
              <van-button size="small" plain type="primary" :loading="uploading" @click="pickAvatar">
                选择图片
              </van-button>
              <van-button v-if="profile?.avatarUrl" size="small" plain @click="removeAvatar">
                移除
              </van-button>
            </div>
          </div>
          <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onFileChange" />
        </div>

        <van-field v-model="nicknameDraft" maxlength="20" label="昵称" placeholder="1–20 个字" clearable />
        <van-cell title="换绑手机号" is-link :value="profile?.phoneMasked ?? ''" @click="toRebind" />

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
  uploadAvatar,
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
const fileInput = ref<HTMLInputElement | null>(null);
const avatarPreview = ref('');
const uploading = ref(false);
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
  avatarPreview.value = '';
  editVisible.value = true;
}

function pickAvatar(): void {
  fileInput.value?.click();
}

/** 选中文件后在 canvas 里压到 512px，避免上传原图（几 MB）撑大请求 */
async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showToast('只支持 JPG / PNG / WebP');
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showToast('图片不能超过 10MB');
    return;
  }

  uploading.value = true;
  try {
    const dataUrl = await shrinkImage(file, 512);
    const result = await uploadAvatar(dataUrl);
    profile.value = await fetchProfile();
    avatarPreview.value = result.avatarUrl;
    if (session.user && profile.value) {
      session.user = { ...session.user, avatarUrl: profile.value.avatarUrl };
    }
    showToast('头像已更新');
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    uploading.value = false;
  }
}

async function removeAvatar(): Promise<void> {
  try {
    await updateProfile({ avatarUrl: null });
    profile.value = await fetchProfile();
    avatarPreview.value = '';
    showToast('已移除头像');
  } catch (error) {
    showToast((error as Error).message);
  }
}

/** 等比缩放到最长边 maxSize，统一转 JPEG */
function shrinkImage(file: File, maxSize: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('浏览器不支持图片压缩'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败'));
    };
    img.src = url;
  });
}

function toRebind(): void {
  editVisible.value = false;
  openRebind();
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
/* ---------- 头像 ---------- */
.avatar__img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}

.avatar-edit {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 4px 0 14px;
  border-bottom: 1px solid var(--zl-border);
  margin-bottom: 6px;
}

.avatar-edit__preview {
  width: 60px;
  height: 60px;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: #d6efe9;
  color: var(--zl-color-primary);
  font-size: 20px;
  font-weight: 600;
}

.avatar-edit__preview img {
  width: 60px;
  height: 60px;
  object-fit: cover;
  display: block;
}

.avatar-edit__body {
  flex: 1;
  min-width: 0;
}

.avatar-edit__label {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.avatar-edit__hint {
  margin: 2px 0 8px;
  font-size: 11px;
  color: var(--zl-text-3);
}

.avatar-edit__actions {
  display: flex;
  gap: 8px;
}
.appbar {
  padding: 2px 0 12px;
}

.appbar__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}

.badge {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.menu {
  padding: 2px var(--zl-space-4);
}

.list-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
  border-bottom: 1px solid var(--zl-border);
  color: inherit;
  cursor: pointer;
}

.list-item:last-child {
  border-bottom: none;
}

.grow {
  flex: 1;
  min-width: 0;
}

.list-item__title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 500;
}

.list-item__title--danger {
  color: var(--zl-color-danger);
}

.list-item__sub {
  margin: 2px 0 0;
  font-size: 11px;
  color: var(--zl-text-3);
}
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
