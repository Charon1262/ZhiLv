<template>
  <div class="login">
    <div class="login__card">
      <div class="brand">
        <span class="brand__mark">知</span>
        <span class="brand__text">知旅 · 运营后台</span>
      </div>

      <el-form :model="form" label-position="top" @submit.prevent="submit">
        <el-form-item label="账号">
          <el-input v-model="form.username" size="large" placeholder="后台账号" autocomplete="username" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input
            v-model="form.password"
            type="password"
            size="large"
            show-password
            placeholder="至少 8 位"
            autocomplete="current-password"
            @keyup.enter="submit"
          />
        </el-form-item>

        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon style="margin-bottom: 12px" />

        <el-button type="primary" size="large" style="width: 100%" :loading="loading" @click="submit">
          登录
        </el-button>
      </el-form>

      <p class="hint">开发环境默认账号：admin / admin12345（上线前必须修改）</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { adminLogin, adminSession, setAdminToken } from '@/api/admin';

const router = useRouter();
const route = useRoute();

const form = reactive({ username: '', password: '' });
const loading = ref(false);
const error = ref('');

async function submit(): Promise<void> {
  error.value = '';
  if (!form.username.trim() || form.password.length < 8) {
    error.value = '请填写账号，密码至少 8 位';
    return;
  }

  loading.value = true;
  try {
    const result = await adminLogin(form.username.trim(), form.password);
    setAdminToken(result.token);
    await adminSession();
    ElMessage.success(`欢迎，${result.admin.displayName}`);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/dashboard';
    await router.replace(redirect);
  } catch (err) {
    error.value = (err as Error).message;
    setAdminToken(null);
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: linear-gradient(160deg, #ecfdf5 0%, #f8fafc 55%);
}

.login__card {
  width: 340px;
  padding: 28px 26px;
  background: #fff;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-lg);
  box-shadow: var(--zl-shadow-md);
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 22px;
}

.brand__mark {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: var(--zl-color-primary);
  color: #fff;
  font-weight: 600;
}

.brand__text {
  font-weight: 600;
  font-size: 15px;
}

.hint {
  margin: 16px 0 0;
  font-size: 11px;
  color: var(--zl-text-3);
  text-align: center;
}
</style>
