<template>
  <div class="login">
    <header class="login__head">
      <h1 class="login__title">知旅</h1>
      <p class="login__sub">先算清楚，再出发</p>
    </header>

    <section class="zl-card">
      <van-field
        v-model="phone"
        type="tel"
        label="手机号"
        placeholder="请输入 11 位手机号"
        maxlength="11"
        clearable
      />
      <van-field
        v-model="code"
        type="digit"
        label="验证码"
        placeholder="6 位验证码"
        maxlength="6"
        clearable
      >
        <template #button>
          <van-button size="small" type="primary" plain :disabled="countdown > 0" :loading="sending" @click="sendCode">
            {{ countdown > 0 ? `${countdown}s` : '获取验证码' }}
          </van-button>
        </template>
      </van-field>

      <p v-if="debugCode" class="login__hint">
        开发模式固定测试码：<b>{{ debugCode }}</b>
      </p>

      <div class="login__agree">
        <van-checkbox v-model="agreed" icon-size="16px" shape="square">
          我已阅读并同意
          <span class="login__link">{{ agreement?.version ?? '服务协议' }}</span>
        </van-checkbox>
      </div>

      <van-button
        block
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        style="margin-top: var(--zl-space-4)"
        @click="submit"
      >
        登录
      </van-button>

      <p class="login__foot zl-muted">
        未注册的手机号将自动创建账号（BR-09：手机号即账号）
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { showToast } from 'vant';
import { fetchAgreement, requestLoginCode } from '@/api/http';
import { useSessionStore } from '@/stores/session';
import type { AgreementInfo } from '@zhilv/contracts';

const router = useRouter();
const route = useRoute();
const session = useSessionStore();

const phone = ref('');
const code = ref('');
const agreed = ref(false);
const sending = ref(false);
const submitting = ref(false);
const countdown = ref(0);
const debugCode = ref('');
const agreement = ref<AgreementInfo | null>(null);

const phoneValid = computed(() => /^1[3-9]\d{9}$/.test(phone.value));
const canSubmit = computed(
  () => phoneValid.value && /^\d{6}$/.test(code.value) && agreed.value && !submitting.value,
);

let timer: number | undefined;

function startCountdown(): void {
  countdown.value = 60;
  timer = window.setInterval(() => {
    countdown.value -= 1;
    if (countdown.value <= 0 && timer) {
      window.clearInterval(timer);
      timer = undefined;
    }
  }, 1000);
}

async function sendCode(): Promise<void> {
  if (!phoneValid.value) {
    showToast('请先填写正确的手机号');
    return;
  }
  sending.value = true;
  try {
    const result = await requestLoginCode(phone.value);
    debugCode.value = result.debugCode ?? '';
    startCountdown();
    showToast('验证码已发送');
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    sending.value = false;
  }
}

async function submit(): Promise<void> {
  if (!canSubmit.value) return;
  submitting.value = true;
  try {
    await session.login(phone.value, code.value, agreement.value?.version ?? '');
    showToast('登录成功');
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/home';
    await router.replace(redirect);
  } catch (error) {
    showToast((error as Error).message);
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    agreement.value = await fetchAgreement();
  } catch {
    agreement.value = null;
  }
});
</script>

<style scoped>
.login {
  min-height: 100vh;
  padding: var(--zl-space-6) var(--zl-space-4);
  background: linear-gradient(180deg, var(--zl-color-primary-bg) 0%, var(--zl-bg-page) 42%);
}

.login__head {
  padding: var(--zl-space-8) var(--zl-space-2) var(--zl-space-6);
}

.login__title {
  margin: 0;
  font-size: 30px;
  letter-spacing: 3px;
}

.login__sub {
  margin: var(--zl-space-2) 0 0;
  color: var(--zl-text-2);
}

.login__hint {
  margin: var(--zl-space-2) var(--zl-space-4) 0;
  padding: var(--zl-space-2) var(--zl-space-3);
  border-radius: var(--zl-radius-sm);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-size: var(--zl-font-sm);
}

.login__agree {
  margin: var(--zl-space-4) var(--zl-space-4) 0;
  font-size: var(--zl-font-sm);
  color: var(--zl-text-2);
}

.login__link {
  color: var(--zl-color-primary);
}

.login__foot {
  margin: var(--zl-space-4) var(--zl-space-4) 0;
  text-align: center;
}
</style>
