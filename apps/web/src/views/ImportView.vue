<template>
  <div class="zl-page">
    <header class="appbar">
      <button class="appbar__icon" aria-label="返回" @click="back">
        <van-icon name="arrow-left" size="18" />
      </button>
      <div>
        <p class="appbar__title">导入攻略</p>
        <p class="appbar__sub">把攻略转成可编辑行程</p>
      </div>
    </header>

    <div class="seg">
      <button :class="['seg__item', mode === 'text' ? 'is-on' : '']" @click="mode = 'text'">粘贴文本</button>
      <button :class="['seg__item', mode === 'link' ? 'is-on' : '']" @click="mode = 'link'">粘贴链接</button>
    </div>

    <template v-if="mode === 'text'">
      <textarea
        v-model="text"
        class="textarea"
        rows="8"
        maxlength="20000"
        placeholder="把攻略正文粘贴到这里…"
      />

      <div class="hint-row">
        <van-icon name="info-o" size="12" />
        <span>支持任意纯文本。我们不抓取链接页面，也不保存原文。</span>
      </div>

      <van-button
        block
        type="primary"
        class="mt-12"
        :loading="parsing"
        :disabled="!text.trim()"
        @click="parse"
      >
        解析攻略
      </van-button>

      <section class="zl-card how">
        <p class="how__title">怎么用</p>
        <p class="how__step">1　在任意 App 里复制攻略正文，不需要链接</p>
        <p class="how__step">2　粘贴到上面，点「解析攻略」</p>
        <p class="how__step">3　勾选你真正想去的点位，再生成行程</p>
      </section>

      <p class="footnote">{{ text.length }} / 20000 · 内容由你提供，仅用于你自己的行程；不会保存原文或对外分发。</p>
    </template>

    <section v-else class="zl-card link-mode">
      链接导入将在后续版本提供。<br />
      目前仅支持公开可访问的内容，且不做自动抓取。<br /><br />
      建议你复制笔记正文，用「粘贴文本」导入。
    </section>

    <section v-if="result && mode === 'text'" class="result">
      <div class="result__head">
        <p class="result__title">解析结果</p>
        <span class="badge badge--warn">请确认后再生成</span>
      </div>

      <div class="import-summary">
        <div class="import-stat">
          <b>{{ result.cityGuess.length }} 城</b>
          <span>{{ result.cityGuess.join(' · ') || '未识别' }}</span>
        </div>
        <div class="import-stat">
          <b>{{ result.dayCountGuess ?? '-' }}</b>
          <span>天</span>
        </div>
        <div class="import-stat">
          <b>{{ result.extracted.length }}</b>
          <span>识别点位</span>
        </div>
      </div>

      <label
        v-for="item in result.extracted"
        :key="`${item.name}-${item.matchedPoiId}`"
        :class="['place', item.pending ? 'place--pending' : '']"
      >
        <input
          v-if="!item.pending"
          type="checkbox"
          :value="item.matchedPoiId as number"
          :checked="selected.includes(item.matchedPoiId as number)"
          @change="toggle(item.matchedPoiId as number)"
        />
        <div class="place__body">
          <p class="place__name">
            {{ item.name }}
            <span v-if="item.pending" class="badge">待补全</span>
          </p>
          <p class="zl-muted">{{ item.sourceSnippet }}</p>
        </div>
        <span v-if="item.suggestedMinutes" class="zl-muted">{{ item.suggestedMinutes }} 分钟</span>
      </label>

      <p v-if="result.extracted.length === 0" class="zl-muted">
        没有识别到内容库里的点位，可以换个写法，或直接在表单里手动选。
      </p>

      <div class="notice">
        <van-icon name="info-o" size="14" />
        <span>只有勾选的点位会进入行程；未识别的信息会标为「待补全」，不影响生成。</span>
      </div>

      <van-button
        block
        type="primary"
        class="mt-12"
        :loading="confirming"
        :disabled="selected.length === 0"
        @click="confirm"
      >
        用这些点位生成行程（已选 {{ selected.length }}）
      </van-button>
      <van-button block plain class="mt-8" @click="reset">重新粘贴</van-button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { showToast } from 'vant';
import type { GuideParseResult } from '@zhilv/contracts';
import { confirmGuide, parseGuide } from '@/api/http';

const DRAFT_KEY = 'zhilv.plan.draft';

const router = useRouter();
const text = ref('');
const mode = ref<'text' | 'link'>('text');

function reset(): void {
  result.value = null;
  selected.value = [];
  text.value = '';
}

function back(): void {
  router.back();
}
const parsing = ref(false);
const confirming = ref(false);
const result = ref<GuideParseResult | null>(null);
const selected = ref<number[]>([]);

function toggle(poiId: number): void {
  const index = selected.value.indexOf(poiId);
  if (index >= 0) selected.value.splice(index, 1);
  else selected.value.push(poiId);
}

async function parse(): Promise<void> {
  parsing.value = true;
  try {
    const parsed = await parseGuide(text.value);
    result.value = parsed;
    selected.value = parsed.extracted
      .filter((item) => !item.pending && item.matchedPoiId !== null)
      .map((item) => item.matchedPoiId as number);
    if (parsed.extracted.length === 0) showToast('没有识别到点位');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    parsing.value = false;
  }
}

async function confirm(): Promise<void> {
  if (!result.value) return;
  confirming.value = true;
  try {
    const confirmed = await confirmGuide(result.value.id, selected.value);
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        destinations: confirmed.condition.destinations,
        startDate: confirmed.condition.startDate,
        endDate: confirmed.condition.startDate,
        travelers: { ...confirmed.condition.travelers, relation: 'family' },
        budgetAmount: confirmed.condition.budgetAmount,
        prefTags: confirmed.condition.prefs ?? { crowd: [], interest: [], pace: [], budget: [] },
        mustVisit: confirmed.condition.mustVisit ?? [],
        savedAt: Date.now(),
      }),
    );
    showToast(`已带入 ${confirmed.accepted.length} 个点位`);
    await router.replace('/plan');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    confirming.value = false;
  }
}
</script>

<style scoped>
.appbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 0 14px;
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

.appbar__title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.appbar__sub {
  margin: 1px 0 0;
  font-size: 11.5px;
  color: var(--zl-text-3);
}

.seg {
  display: grid;
  grid-auto-flow: column;
  gap: 4px;
  padding: 3px;
  margin-bottom: 12px;
  border-radius: 11px;
  background: #eef2f6;
}

.seg__item {
  border: none;
  background: none;
  padding: 7px 4px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--zl-text-3);
}

.seg__item.is-on {
  background: #fff;
  color: var(--zl-text-1);
  box-shadow: var(--zl-shadow-sm);
}

.textarea {
  width: 100%;
  padding: 12px;
  border: 1px solid var(--zl-border);
  border-radius: 13px;
  background: #fff;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  resize: vertical;
  outline: none;
}

.textarea:focus {
  border-color: var(--zl-color-primary);
}

.hint-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 9px;
  font-size: 11px;
  color: var(--zl-text-3);
  line-height: 1.6;
}

.mt-12 {
  margin-top: 12px;
}

.mt-8 {
  margin-top: 8px;
}

.how {
  margin-top: 16px;
}

.how__title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.how__step {
  margin: 0;
  font-size: 12px;
  color: var(--zl-text-2);
  line-height: 1.9;
}

.footnote {
  margin: 16px 0 0;
  font-size: 10.5px;
  color: var(--zl-text-3);
  line-height: 1.7;
}

.link-mode {
  font-size: 12.5px;
  color: var(--zl-text-2);
  line-height: 1.9;
}

/* ---------- 解析结果 ---------- */
.result {
  margin-top: 16px;
}

.result__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.result__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.badge {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
}

.badge--warn {
  background: #fffbeb;
  color: #b45309;
}

.import-summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 12px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid var(--zl-border);
  border-radius: 13px;
}

.import-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: center;
}

.import-stat b {
  font-size: 16px;
}

.import-stat span {
  font-size: 10.5px;
  color: var(--zl-text-3);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 12px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  font-size: 11px;
  line-height: 1.6;
}
.back {
  display: inline-block;
  margin-bottom: var(--zl-space-2);
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

.editor {
  width: 100%;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-md);
  padding: var(--zl-space-3);
  font-size: var(--zl-font-sm);
  font-family: inherit;
  line-height: 1.6;
  resize: vertical;
  outline: none;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: var(--zl-space-2);
}

.note {
  margin: var(--zl-space-2) 0 0;
  font-size: var(--zl-font-xs);
}

.sec__title {
  margin: 0;
  font-size: var(--zl-font-md);
  font-weight: 600;
}

.place {
  display: flex;
  align-items: center;
  gap: var(--zl-space-3);
  padding: var(--zl-space-3) 0;
  border-bottom: 1px solid var(--zl-border);
}

.place--pending {
  opacity: 0.6;
}

.place__body {
  flex: 1;
  min-width: 0;
}

.place__name {
  margin: 0 0 2px;
  font-size: var(--zl-font-sm);
  font-weight: 600;
}

.badge {
  margin-left: var(--zl-space-1);
  font-size: 10px;
  font-weight: 400;
  color: var(--zl-color-warning);
  background: #fffbeb;
  padding: 1px 6px;
  border-radius: var(--zl-radius-full);
}
</style>
