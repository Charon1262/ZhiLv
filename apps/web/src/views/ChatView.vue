<template>
  <div class="chat">
    <header class="chat__head">
      <router-link to="/plan" class="chat__back">← 返回</router-link>
      <span class="chat__title">对话生成</span>
      <span class="chat__hint">规则版</span>
    </header>

    <main ref="listRef" class="chat__list">
      <div
        v-for="(message, index) in messages"
        :key="index"
        :class="['bubble', message.role === 'user' ? 'bubble--me' : 'bubble--ai']"
      >
        {{ message.text }}
      </div>
      <p v-if="sending" class="thinking">正在理解…</p>
    </main>

    <footer class="chat__foot">
      <div v-if="canConfirm" class="confirm">
        <p class="confirm__text">{{ summary }}</p>
        <van-button size="small" type="primary" :loading="confirming" @click="confirm">
          确认并生成
        </van-button>
      </div>

      <div class="composer">
        <input
          v-model="input"
          class="composer__input"
          placeholder="例如：下周末带娃去上海玩三天，预算三千五"
          :disabled="sending"
          @keyup.enter="send"
        />
        <van-button size="small" type="primary" :disabled="!input.trim() || sending" @click="send">
          发送
        </van-button>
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
const listRef = ref<HTMLElement | null>(null);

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
    await router.replace('/plan');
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
.chat {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--zl-tabbar-height));
  background: var(--zl-bg-page);
}

.chat__head {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
  padding: var(--zl-space-3) var(--zl-space-4);
  background: #fff;
  border-bottom: 1px solid var(--zl-border);
}

.chat__back {
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.chat__title {
  font-weight: 600;
}

.chat__hint {
  margin-left: auto;
  font-size: 10px;
  color: var(--zl-color-warning);
  background: #fffbeb;
  padding: 2px 6px;
  border-radius: var(--zl-radius-full);
}

.chat__list {
  flex: 1;
  overflow-y: auto;
  padding: var(--zl-space-4);
}

.bubble {
  max-width: 80%;
  margin-bottom: var(--zl-space-3);
  padding: var(--zl-space-3);
  border-radius: var(--zl-radius-lg);
  font-size: var(--zl-font-sm);
  line-height: 1.6;
  word-break: break-word;
}

.bubble--ai {
  background: #fff;
  border: 1px solid var(--zl-border);
  border-top-left-radius: 4px;
}

.bubble--me {
  margin-left: auto;
  background: var(--zl-color-primary);
  color: #fff;
  border-top-right-radius: 4px;
}

.thinking {
  margin: 0;
  color: var(--zl-text-3);
  font-size: var(--zl-font-xs);
}

.chat__foot {
  padding: var(--zl-space-3) var(--zl-space-4) var(--zl-space-4);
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

.composer {
  display: flex;
  gap: var(--zl-space-2);
}

.composer__input {
  flex: 1;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-full);
  padding: 8px 14px;
  font-size: var(--zl-font-sm);
  outline: none;
}
</style>
