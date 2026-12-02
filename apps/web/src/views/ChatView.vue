<template>
  <div class="chat">
    <header class="appbar">
      <button class="appbar__icon" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <div class="appbar__main">
        <p class="appbar__title">直接说，帮你排</p>
        <p class="appbar__sub">说一句话，我来解析条件</p>
      </div>
      <div class="appbar__right">
        <button class="appbar__icon" aria-label="改用表单" @click="goForm">
          <van-icon name="edit" size="17" />
        </button>
      </div>
    </header>

    <main ref="listRef" class="chat-scroll">
      <p class="chat-day">今天 {{ nowText }}</p>
      <div
        v-for="(message, index) in messages"
        :key="index"
        :class="['msg', message.role === 'user' ? 'msg--me' : '']"
      >
        <span class="msg__avatar">{{ message.role === 'user' ? '我' : '知' }}</span>
        <div class="bubble">{{ message.text }}</div>
      </div>
      <div v-if="sending" class="msg">
        <span class="msg__avatar">知</span>
        <div class="bubble typing">正在理解</div>
      </div>
    </main>

    <footer class="chat__foot">
      <div v-if="inferred.length > 0" class="hints">
        <span class="hints__label">我的理解</span>
        <span v-for="(item, index) in inferred" :key="index" class="hints__item">{{ item }}</span>
      </div>

      <div v-if="canConfirm" class="confirm">
        <p class="confirm__text">{{ summary }}</p>
        <van-button size="small" type="primary" :loading="confirming" @click="confirm">
          确认并生成
        </van-button>
      </div>

      <div class="chat-bar">
        <input
          v-model="input"
          placeholder="比如：下周末带娃去上海苏州玩三天，预算三千五"
          :disabled="sending"
          @keyup.enter="send"
        />
        <button aria-label="发送" :disabled="!input.trim() || sending" @click="send">
          <van-icon name="guide-o" size="18" />
        </button>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { showToast } from 'vant';
import { confirmChat, createChatSession, sendChatMessage } from '@/api/http';
import type { ChatMessagePayload, ConditionDraft } from '@zhilv/contracts';

const DRAFT_KEY = 'zhilv.plan.draft';

const router = useRouter();
const messages = ref<ChatMessagePayload[]>([]);
const input = ref('');
const sending = ref(false);
const confirming = ref(false);
const sessionId = ref<number | null>(null);
const canConfirm = ref(false);
const parsed = ref<ConditionDraft | null>(null);
const inferred = ref<string[]>([]);
const listRef = ref<HTMLElement | null>(null);

const nowText = computed(() => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
});

function back(): void {
  router.back();
}

function goForm(): void {
  void router.push('/plan');
}

const summary = computed(() => {
  const draft = parsed.value;
  if (!draft) return '';
  const people = (draft.travelers?.adults ?? 0) + (draft.travelers?.children ?? 0) + (draft.travelers?.elders ?? 0);
  return `${draft.destinations.join('、')} · ${draft.dayCount} 天 · ${people} 人 · 预算 ¥${draft.budgetAmount}`;
});

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const element = listRef.value;
  if (element) element.scrollTop = element.scrollHeight;
}

async function init(): Promise<void> {
  try {
    const session = await createChatSession();
    sessionId.value = session.sessionId;
    messages.value = [...session.messages];
    await scrollToBottom();
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function send(): Promise<void> {
  const text = input.value.trim();
  if (!text || !sessionId.value || sending.value) return;

  input.value = '';
  messages.value.push({ role: 'user', text, at: new Date().toISOString() });
  sending.value = true;
  await scrollToBottom();

  try {
    const turn = await sendChatMessage(sessionId.value, text);
    messages.value.push({ role: 'assistant', text: turn.reply, at: new Date().toISOString() });
    parsed.value = turn.parsed;
    canConfirm.value = turn.canConfirm;
    inferred.value = turn.inferred ?? [];
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    sending.value = false;
    await scrollToBottom();
  }
}

async function confirm(): Promise<void> {
  if (!sessionId.value) return;
  confirming.value = true;
  try {
    const result = await confirmChat(sessionId.value);
    // 确认后把条件写入草稿，交给规划页微调后生成
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        destinations: result.condition.destinations,
        startDate: result.condition.startDate,
        endDate: addDays(result.condition.startDate, result.condition.dayCount - 1),
        travelers: { ...result.condition.travelers, relation: 'family' },
        budgetAmount: result.condition.budgetAmount,
        prefTags: result.condition.prefs ?? { crowd: [], interest: [], pace: [], budget: [] },
        mustVisit: result.condition.mustVisit ?? [],
        savedAt: Date.now(),
      }),
    );
    showToast('条件已确认');
    // 条件已齐，跳到规划页并自动开始生成，不再要求手动点一次
    await router.replace('/plan?autostart=1');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    confirming.value = false;
  }
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

onMounted(init);
</script>

<style scoped>
.hints {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 0 4px 6px;
}

.hints__label {
  font-size: 10.5px;
  color: var(--zl-text-3);
}

.hints__item {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--zl-bg-subtle);
  color: var(--zl-text-2);
  font-size: 10.5px;
}

.chat {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--zl-tabbar-height));
  background: #f7f8fa;
}

/* ---------- 顶栏 ---------- */
.appbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--zl-space-3) var(--zl-space-4);
  background: #fff;
  border-bottom: 1px solid var(--zl-border);
}

.appbar__main {
  flex: 1;
  min-width: 0;
}

.appbar__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.appbar__sub {
  margin: 1px 0 0;
  font-size: 11.5px;
  color: var(--zl-text-3);
}

.appbar__right {
  display: flex;
  gap: 2px;
}

.appbar__icon {
  width: 34px;
  height: 34px;
  flex: none;
  border: none;
  background: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--zl-text-2);
}

/* ---------- 消息列表 ---------- */
.chat-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px 14px 18px;
}

.chat-day {
  margin: 10px 0 14px;
  text-align: center;
  font-size: 10.5px;
  color: var(--zl-text-3);
}

.msg {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
}

.msg--me {
  flex-direction: row-reverse;
}

.msg__avatar {
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 9px;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  background: var(--zl-color-primary);
  color: #fff;
}

.msg--me .msg__avatar {
  background: #dfe6ef;
  color: var(--zl-color-primary);
}

.bubble {
  max-width: 258px;
  padding: 10px 12px;
  border-radius: 13px;
  background: #fff;
  border: 1px solid var(--zl-border);
  font-size: 13px;
  line-height: 1.6;
  color: var(--zl-text-1);
  box-shadow: var(--zl-shadow-sm);
  word-break: break-word;
}

.msg--me .bubble {
  background: var(--zl-color-primary);
  border-color: var(--zl-color-primary);
  color: #fff;
}

.typing {
  color: var(--zl-text-3);
}

/* ---------- 输入区 ---------- */
.chat__foot {
  flex: none;
  padding: 9px 14px var(--zl-space-4);
  background: #fff;
  border-top: 1px solid var(--zl-border);
}

.confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--zl-space-3);
  margin-bottom: var(--zl-space-3);
  padding: var(--zl-space-2) var(--zl-space-3);
  border-radius: var(--zl-radius-md);
  background: var(--zl-color-primary-bg);
}

.confirm__text {
  margin: 0;
  font-size: var(--zl-font-xs);
  color: var(--zl-color-primary);
}

.chat-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chat-bar input {
  flex: 1;
  height: 40px;
  border-radius: 999px;
  border: 1px solid var(--zl-border);
  padding: 0 15px;
  font-size: 13px;
  outline: none;
  background: #f7f8fa;
}

.chat-bar input:focus {
  border-color: var(--zl-color-primary);
  background: #fff;
}

.chat-bar button {
  flex: none;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 50%;
  background: var(--zl-color-primary);
  color: #fff;
  display: grid;
  place-items: center;
}

.chat-bar button:disabled {
  opacity: 0.45;
}
</style>