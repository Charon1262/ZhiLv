<template>
  <div class="zl-page">
    <router-link to="/plan" class="back">← 返回</router-link>
    <h1 class="zl-title">导入攻略</h1>
    <p class="zl-muted">粘贴一段攻略文字，自动识别里面的点位；确认后带去生成。</p>

    <section class="zl-card">
      <textarea
        v-model="text"
        class="editor"
        rows="7"
        maxlength="20000"
        placeholder="例如：&#10;D1 上海：上午去外滩看江景，下午逛豫园&#10;D2 苏州：拙政园要早去，苏州博物馆需预约"
      />
      <div class="row">
        <span class="zl-muted">{{ text.length }} / 20000</span>
        <van-button size="small" type="primary" :loading="parsing" :disabled="!text.trim()" @click="parse">
          解析
        </van-button>
      </div>
      <p class="zl-muted note">为了隐私，服务端不保存原文，只记录字数与识别结果。</p>
    </section>

    <section v-if="result" class="zl-card">
      <div class="zl-row">
        <h2 class="sec__title">识别结果</h2>
        <span class="zl-muted">已选 {{ selected.length }} 个</span>
      </div>
      <p class="zl-muted">
        城市：{{ result.cityGuess.join('、') || '未识别' }}
        <template v-if="result.dayCountGuess"> · 约 {{ result.dayCountGuess }} 天</template>
      </p>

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

      <van-button
        block
        type="primary"
        :loading="confirming"
        :disabled="selected.length === 0"
        style="margin-top: var(--zl-space-4)"
        @click="confirm"
      >
        确认并生成
      </van-button>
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
