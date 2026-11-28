import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { SessionUser } from '@zhilv/contracts';
import {
  fetchSession,
  getToken,
  loginByCode,
  logoutSession,
  setToken,
} from '@/api/http';

/**
 * 登录态。token 存 localStorage，会话本身在服务端 Redis（ADR-06）。
 */
export const useSessionStore = defineStore('session', () => {
  const token = ref<string | null>(getToken());
  const user = ref<SessionUser | null>(null);
  const restoring = ref(false);

  const isLoggedIn = computed(() => Boolean(token.value));
  const nickname = computed(() => user.value?.nickname ?? '未登录');
  const phoneMasked = computed(() => user.value?.phoneMasked ?? '');

  async function login(phone: string, code: string, agreementVersion: string): Promise<void> {
    const result = await loginByCode({ phone, code, agreementVersion });
    token.value = result.token;
    setToken(result.token);
    user.value = result.user;
  }

  async function restore(): Promise<void> {
    if (!token.value || restoring.value) return;
    restoring.value = true;
    try {
      const info = await fetchSession();
      user.value = info.user;
    } catch {
      clear();
    } finally {
      restoring.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      await logoutSession();
    } catch {
      // 会话可能已过期，忽略，本地照常清理
    } finally {
      clear();
    }
  }

  function clear(): void {
    token.value = null;
    user.value = null;
    setToken(null);
  }

  return { token, user, isLoggedIn, nickname, phoneMasked, restoring, login, restore, logout, clear };
});
