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
      <button :class="['seg__item', mode === 'text' ? 'is-on' : '']" @click="switchMode('text')">粘贴文本</button>
      <button :class="['seg__item', mode === 'link' ? 'is-on' : '']" @click="switchMode('link')">粘贴链接</button>
    </div>

    <!-- 文本分栏 -->
    <template v-if="mode === 'text'">
      <textarea
        v-model="text"
        class="textarea"
        rows="8"
        :maxlength="MAX_TEXT"
        placeholder="把攻略正文粘贴到这里…"
      />

      <div class="hint-row">
        <van-icon name="info-o" size="12" />
        <span>支持任意纯文本。内容仅用于你自己的行程；不保存原文。</span>
      </div>

      <p v-if="text.length > PARSE_LIMIT" class="hint-row hint-row--warn">
        <van-icon name="warning-o" size="12" />
        <span>内容较长：超出 {{ PARSE_LIMIT }} 字的部分不会参与解析。</span>
      </p>

      <van-button
        block
        type="primary"
        class="mt-12"
        :loading="parsing"
        :disabled="!text.trim() || parsing"
        @click="parse"
      >
        {{ parsing ? '正在解析…' : '解析攻略' }}
      </van-button>

      <section class="zl-card how">
        <p class="how__title">怎么用</p>
        <p class="how__step">1　在任意 App 里复制攻略正文，不需要链接</p>
        <p class="how__step">2　粘贴到上面，点「解析攻略」</p>
        <p class="how__step">3　勾选你真正想去的点位，再生成行程</p>
      </section>

      <p class="footnote">{{ text.length }} / {{ MAX_TEXT }} 字</p>
    </template>

    <!-- 链接分栏：粘贴整段小红书分享文案或链接，由服务端读取该篇笔记的公开正文 -->
    <template v-else>
      <textarea
        v-model="linkText"
        class="textarea textarea--link"
        rows="4"
        :maxlength="MAX_LINK"
        placeholder="粘贴小红书分享文案或链接"
        @input="clearLinkInputError"
      />

      <p v-if="linkInputError" class="input-error">{{ linkInputError }}</p>

      <div class="hint-row">
        <van-icon name="info-o" size="12" />
        <span>只读取这篇笔记的公开正文；不保存原文与原图</span>
      </div>

      <van-button
        block
        type="primary"
        class="mt-12"
        :loading="parsing"
        :disabled="!linkText.trim() || parsing"
        @click="parseLink"
      >
        {{ parsing ? '正在打开链接…' : '解析链接' }}
      </van-button>

      <section class="zl-card how">
        <p class="how__title">怎么用</p>
        <p class="how__step">1　在小红书点「分享 → 复制链接」</p>
        <p class="how__step">2　整段粘贴到上面，点「解析链接」</p>
        <p class="how__step">3　勾选点位后生成行程</p>
      </section>

      <p class="footnote">{{ linkText.length }} / {{ MAX_LINK }} 字</p>
    </template>

    <!-- 解析中 -->
    <section v-if="parsing" class="zl-card loading">
      <van-skeleton title :row="4" />
      <p class="zl-muted loading__text">{{ loadingText }}</p>
    </section>

    <!-- 解析失败：保留输入，可直接重试；链接失败还要一键切到粘贴正文 -->
    <section v-else-if="parseError" class="zl-card fail">
      <p class="err">{{ parseError }}</p>
      <template v-if="showSwitchToText">
        <van-button block type="primary" size="small" @click="switchToText">改为粘贴正文</van-button>
        <van-button block plain type="primary" size="small" class="mt-8" @click="retryParse">重试</van-button>
      </template>
      <van-button v-else size="small" plain type="primary" @click="retryParse">重试</van-button>
    </section>

    <!-- 解析结果：文本 / 链接共用 -->
    <section v-else-if="result" class="result">
      <div class="result__head">
        <p class="result__title">解析结果</p>
        <span class="badge badge--warn">请确认后再生成</span>
      </div>

      <!-- 来源卡：仅链接导入，不参与任何提交逻辑 -->
      <section v-if="linkSource" class="zl-card source-card">
        <p class="source-card__row">来源：小红书 · {{ linkSource.title || '未命名笔记' }}</p>
        <p class="source-card__row">作者：{{ linkSource.author || '未获取' }}</p>
        <!-- 小红书图片 CDN 有外站 Referer 防盗链：带上本站来源会被判盗链返回 403，
             no-referrer 后与直接打开图片一致（设计 07 §4 实测无 Referer 可访问） -->
        <div v-if="visibleLinkImages.length > 0" class="source-card__thumbs">
          <button
            v-for="image in visibleLinkImages"
            :key="image"
            type="button"
            class="thumb"
            aria-label="查看笔记配图"
            @click="openImagePreview(image)"
          >
            <img
              :src="image"
              alt="笔记配图"
              class="thumb__img"
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="hideBrokenImage(image)"
            />
          </button>
        </div>
        <p class="source-card__note">图片仅用于对照，不保存</p>
      </section>

      <!-- 顶部警告条 -->
      <div v-if="result.warnings.length > 0" class="warn-banner">
        <p v-for="(warning, index) in result.warnings" :key="`${warning.code}-${index}`" class="warn-banner__row">
          <van-icon name="warning-o" size="13" />
          <span>{{ warningLabel(warning) }}</span>
        </p>
      </div>

      <!-- 三栏摘要 -->
      <div class="import-summary">
        <div class="import-stat">
          <b>{{ result.cities.length }} 城</b>
          <span>{{ citySummary }}</span>
        </div>
        <div class="import-stat">
          <b>{{ dayCountText }}</b>
          <span>{{ dayCountHint }}</span>
        </div>
        <div class="import-stat">
          <b>{{ result.counts.usable }}</b>
          <span>可用点位</span>
        </div>
      </div>

      <!-- 已识别条件 -->
      <section class="zl-card group">
        <div class="group__head">
          <p class="group__title">已识别条件</p>
          <span :class="['group__tag', hasRecognized ? '' : 'group__tag--todo']">
            {{ hasRecognized ? '来自攻略' : '未识别' }}
          </span>
        </div>

        <div class="field">
          <span class="field__label">城市</span>
          <div class="cities">
            <span v-for="city in result.cities" :key="city.name" :class="['city', city.opened ? '' : 'city--off']">
              {{ city.name }}
              <em v-if="!city.opened">未开通</em>
            </span>
            <span v-if="result.cities.length === 0" class="zl-muted">未识别出城市</span>
          </div>
        </div>
        <p v-if="hasClosedCity" class="hint-text">
          该城市暂未开通，可改为 上海 / 杭州 / 苏州 / 南京；这些城市的点位不可勾选。
        </p>

        <div class="field field--row">
          <span class="field__label">天数</span>
          <van-stepper v-model="dayCount" :min="1" :max="15" integer />
        </div>

        <div class="field">
          <span class="field__label">点位 · 已选 {{ selectedKeys.length }} / {{ selectableCount }}</span>
        </div>

        <div
          v-for="place in result.places"
          :key="place.key"
          :class="['place', place.cityOpened ? '' : 'place--off']"
          @click="togglePlace(place)"
        >
          <van-checkbox
            :model-value="selectedKeys.includes(place.key)"
            :disabled="!place.cityOpened"
          />
          <div class="place__body">
            <p class="place__name">
              {{ place.name }}
              <span :class="['place__tag', placeTagClass(place)]">{{ placeTagText(place) }}</span>
            </p>
            <p v-if="place.evidence" class="zl-muted">{{ place.evidence }}</p>
          </div>
          <span v-if="place.suggestedMinutes" class="place__min">{{ place.suggestedMinutes }} 分钟</span>
        </div>

        <p v-if="result.places.length === 0" class="zl-muted empty">
          没有识别到地点。可以换个写法，或直接在表单里手动选点位。
        </p>
        <p class="hint-text">「未核实」的点位以占位节点排入行程并标注，不影响生成；「城市暂未开通」的点位不可选。</p>
      </section>

      <!-- 待补填条件：日期、预算、人数一律不猜 -->
      <section class="zl-card group">
        <div class="group__head">
          <p class="group__title">待补填条件</p>
          <span class="group__tag group__tag--todo">需要你确认</span>
        </div>

        <div class="field field--row">
          <span class="field__label">出发日期</span>
          <input v-model="startDate" type="date" class="date-input" />
        </div>

        <van-field
          v-model="budgetAmount"
          type="number"
          label="总预算"
          placeholder="例如 3000"
          :border="false"
        >
          <template #right-icon><span class="unit">元</span></template>
        </van-field>

        <div class="field field--row">
          <span class="field__label">成人</span>
          <van-stepper v-model="adults" :min="1" :max="20" integer />
        </div>
        <div class="field field--row">
          <span class="field__label">儿童</span>
          <van-stepper v-model="children" :min="0" :max="20" integer />
        </div>
        <div class="field field--row">
          <span class="field__label">老人</span>
          <van-stepper v-model="elders" :min="0" :max="20" integer />
        </div>
        <p class="hint-text">日期与预算不做默认填充：由你决定，系统只按你填的来排。</p>
      </section>

      <div class="notice">
        <van-icon name="info-o" size="14" />
        <span>只有勾选的点位会进入行程；解析只在本次使用，不保存原文。</span>
      </div>

      <p v-if="missingHints.length > 0" class="err">还差：{{ missingHints.join('、') }}</p>

      <van-button
        block
        type="primary"
        class="mt-12"
        :loading="confirming"
        :disabled="!canConfirm"
        @click="confirm"
      >
        用选中的 {{ selectedKeys.length }} 个点位生成行程
      </van-button>
      <van-button block plain class="mt-8" @click="reset">重新粘贴</van-button>
    </section>

    <p class="footnote footnote--legal">
      链接里的内容来自公开笔记，版权归原作者；图片仅当次展示，不保存、不分发。
    </p>

    <!--
      图片预览：不用 showImagePreview —— 它默认 closeable=false、滑动容器铺满全屏，
      只有恰好点中图片才能关闭，四周空白点了没反应。这里自绘浮层：
      关闭按钮 + 左右按钮 + 滑动切换 + 点任意处关闭，出口明确。
    -->
    <Teleport to="body">
      <div
        v-if="previewOpen"
        class="preview"
        role="dialog"
        aria-modal="true"
        aria-label="笔记配图预览"
        @click="onPreviewClick"
      >
        <div class="preview__bar">
          <span class="preview__index">{{ previewIndex + 1 }} / {{ previewImages.length }}</span>
          <button type="button" class="preview__close" aria-label="关闭预览" @click.stop="closePreview">
            <van-icon name="cross" size="20" />
          </button>
        </div>

        <div
          class="preview__stage"
          @touchstart.passive="onPreviewTouchStart"
          @touchend="onPreviewTouchEnd"
        >
          <img
            v-if="previewCurrent"
            :key="previewCurrent"
            :src="previewCurrent"
            alt="笔记配图"
            class="preview__img"
            referrerpolicy="no-referrer"
            @error="onPreviewImageError"
          />
        </div>

        <template v-if="previewImages.length > 1">
          <button
            type="button"
            class="preview__nav preview__nav--prev"
            aria-label="上一张"
            @click.stop="stepPreview(-1)"
          >
            <van-icon name="arrow-left" size="22" />
          </button>
          <button
            type="button"
            class="preview__nav preview__nav--next"
            aria-label="下一张"
            @click.stop="stepPreview(1)"
          >
            <van-icon name="arrow" size="22" />
          </button>
        </template>

        <p class="preview__hint">点任意处或右上角关闭 · 左右切换</p>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { showToast } from 'vant';
import { ApiError } from '@zhilv/api-client';
import { ErrorCode } from '@zhilv/contracts';
import type {
  GuideConfirmInput,
  GuideImportSource,
  GuideParseResult,
  GuidePlace,
  GuideWarning,
  GuideWarningCode,
  PlanDraft,
} from '@zhilv/contracts';
import { confirmGuide, parseGuide, parseGuideLink } from '@/api/http';

const DRAFT_KEY = 'zhilv.plan.draft';
/** 输入上限（契约 20KB / 20000 字） */
const MAX_TEXT = 20000;
/** 后端只解析前 8000 字（设计 §5.1），提前告知，避免用户以为全文都用了 */
const PARSE_LIMIT = 8000;
/** 分享文案上限：契约 link 为 1–4000 字（设计 07 §7） */
const MAX_LINK = 4000;
const MAX_DAY_COUNT = 15;

/** 警告码对应的用户话术；后端 message 作兜底 */
const WARNING_LABELS: Partial<Record<GuideWarningCode, string>> = {
  amap_unavailable: '高德核验暂不可用，点位统一标为「未核实」，仍可排入行程',
  city_unrecognized: '没识别出城市，请确认这份攻略是哪座城市',
  city_not_opened: '有城市暂未开通，该城市的点位不可勾选',
  day_count_missing: '没识别出天数，请手动选择',
  truncated: '内容超过 8000 字，超出部分未参与解析',
};

const router = useRouter();

const text = ref('');
/** 链接分栏的输入：整段分享文案或单独链接，原样提交给服务端提取 URL */
const linkText = ref('');
const mode = ref<'text' | 'link'>('text');

const parsing = ref(false);
const parseError = ref('');
/** 400（链接里没有小红书地址 / 域名不支持）：提示挂在输入框下方，而不是错误卡 */
const linkInputError = ref('');
/** 链接导入失败的业务码：决定错误卡是给「改为粘贴正文」还是只给「重试」 */
const linkFailureCode = ref<number | null>(null);
const result = ref<GuideParseResult | null>(null);
/** 缩略图加载失败即隐藏该项，避免破图（设计 07 §9.2） */
const failedImageUrls = ref<string[]>([]);

/* ---------- 图片预览（自绘浮层，保证有明确出口） ---------- */
const previewOpen = ref(false);
/** 打开时快照一份图片列表：预览过程中不再受缩略图加载失败的影响 */
const previewImages = ref<string[]>([]);
const previewIndex = ref(0);
const previewCurrent = computed(() => previewImages.value[previewIndex.value] ?? '');
/** 触摸滑动的起点与「本次手势已切换过」标记，避免滑动后又触发一次点击关闭 */
let previewTouchStartX = 0;
let previewTouchStartY = 0;
let previewSwiped = false;

/** 勾选的是点位 key（未核实点位没有 poiId，只能用 key 回传） */
const selectedKeys = ref<string[]>([]);

const dayCount = ref(1);
const startDate = ref('');
const budgetAmount = ref('');
const adults = ref(2);
const children = ref(0);
const elders = ref(0);
const confirming = ref(false);

/* ---------- 摘要与状态 ---------- */

const openedCityCount = computed(
  () => result.value?.cities.filter((city) => city.opened).length ?? 0,
);
const closedCityCount = computed(
  () => result.value?.cities.filter((city) => !city.opened).length ?? 0,
);
const hasClosedCity = computed(() => closedCityCount.value > 0);

const citySummary = computed(() => {
  if (!result.value || result.value.cities.length === 0) return '未识别';
  return `已开通 ${openedCityCount.value} · 未开通 ${closedCityCount.value}`;
});

const dayCountText = computed(() => {
  const guess = result.value?.dayCountGuess;
  return guess?.value ? `${guess.value} 天` : '待确认';
});

const dayCountHint = computed(() => {
  const guess = result.value?.dayCountGuess;
  if (!guess?.value) return '需你选择';
  return guess.source === 'text' || guess.source === 'inferred' ? '来自攻略' : '需你确认';
});

const selectableCount = computed(
  () => result.value?.places.filter((place) => place.cityOpened).length ?? 0,
);

/** 至少识别出一项条件才算「来自攻略」，否则如实标「未识别」 */
const hasRecognized = computed(() => {
  const parsed = result.value;
  if (!parsed) return false;
  return parsed.cities.length > 0 || parsed.places.length > 0 || parsed.dayCountGuess.value !== null;
});

const missingHints = computed(() => {
  const hints: string[] = [];
  if (selectedKeys.value.length === 0) hints.push('至少勾选 1 个点位');
  if (!startDate.value) hints.push('出发日期');
  const budget = Number(budgetAmount.value);
  if (!budgetAmount.value.trim() || Number.isNaN(budget) || budget <= 0) hints.push('预算');
  if (!Number.isInteger(dayCount.value) || dayCount.value < 1) hints.push('天数');
  return hints;
});

const canConfirm = computed(() => missingHints.value.length === 0 && !confirming.value);

const loadingText = computed(() =>
  mode.value === 'link' ? '正在打开链接并识别点位…' : '正在识别点位…',
);

/**
 * 链接失败的降级口径：除 12008（解析服务暂不可用，属临时故障，重试即可）外，
 * 其余失败都必须给「改为粘贴正文」，不能把用户堵死（设计 07 §9.3 / D5）。
 */
const showSwitchToText = computed(
  () => mode.value === 'link' && linkFailureCode.value !== ErrorCode.GuideParseFailed,
);

/** 来源卡只在链接导入时出现；对旧后端缺字段做防御，避免结果区整体渲染失败 */
const linkSource = computed<GuideImportSource | null>(() => {
  const source = result.value?.importSource;
  return source && source.type === 'link' ? source : null;
});

const linkImages = computed<string[]>(() => {
  const images = linkSource.value?.images;
  return Array.isArray(images) ? images : [];
});

const visibleLinkImages = computed(() =>
  linkImages.value.filter((url) => !failedImageUrls.value.includes(url)),
);

/* ---------- 展示文案 ---------- */

function warningLabel(warning: GuideWarning): string {
  return WARNING_LABELS[warning.code] ?? warning.message;
}

/** matched / verified 都是「可直接用」；unverified 需用户自己判断 */
function placeTagText(place: GuidePlace): string {
  if (!place.cityOpened) return '城市暂未开通';
  return place.status === 'unverified' ? '未核实' : '可直接用';
}

function placeTagClass(place: GuidePlace): string {
  if (!place.cityOpened) return 'place__tag--off';
  return place.status === 'unverified' ? 'place__tag--pending' : 'place__tag--ok';
}

/* ---------- 交互 ---------- */

function togglePlace(place: GuidePlace): void {
  if (!place.cityOpened) {
    showToast('该城市暂未开通，可改为 上海 / 杭州 / 苏州 / 南京');
    return;
  }
  const index = selectedKeys.value.indexOf(place.key);
  if (index >= 0) selectedKeys.value.splice(index, 1);
  else selectedKeys.value.push(place.key);
}

function resetResult(): void {
  result.value = null;
  selectedKeys.value = [];
  parseError.value = '';
  linkInputError.value = '';
  linkFailureCode.value = null;
  failedImageUrls.value = [];
  closePreview();
}

function reset(): void {
  resetResult();
  text.value = '';
  linkText.value = '';
}

function back(): void {
  router.back();
}

/** 切换分栏时清掉上一分栏的结果，避免输入区和结果区对不上 */
function switchMode(next: 'text' | 'link'): void {
  if (mode.value === next) return;
  mode.value = next;
  resetResult();
}

function clampDayCount(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_DAY_COUNT, Math.max(1, Math.round(value)));
}

/** 解析成功后按默认值回填：天数取攻略值，可勾的点位里「可直接用」默认勾选 */
function applyParsed(parsed: GuideParseResult): void {
  dayCount.value = clampDayCount(parsed.dayCountGuess.value ?? 1);
  // D4：unverified 可勾但不默认勾，避免把没核实的点位塞进必去清单
  selectedKeys.value = parsed.places
    .filter((place) => place.cityOpened && place.status !== 'unverified')
    .map((place) => place.key);
}

function errorCodeOf(error: unknown): number | null {
  return error instanceof ApiError ? error.code : null;
}

function errorMessageOf(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  return message.trim() || fallback;
}

async function parse(): Promise<void> {
  const content = text.value.trim();
  if (!content) {
    showToast('请先粘贴攻略内容');
    return;
  }
  parsing.value = true;
  resetResult();
  try {
    const parsed = await parseGuide(content);
    result.value = parsed;
    applyParsed(parsed);
    if (parsed.places.length === 0) showToast('没有识别到点位，可以换个写法');
  } catch (error) {
    // 503（12008 解析服务不可用）也走这里：保留输入，直接重试
    const message = errorMessageOf(error, '解析失败，请稍后重试');
    parseError.value = message;
    showToast(message);
  } finally {
    parsing.value = false;
  }
}

async function parseLink(): Promise<void> {
  const content = linkText.value.trim();
  if (!content) {
    showToast('请先粘贴小红书分享链接或分享文案');
    return;
  }
  parsing.value = true;
  resetResult();
  try {
    const parsed = await parseGuideLink(content);
    result.value = parsed;
    applyParsed(parsed);
    if (parsed.places.length === 0) showToast('没有识别到点位，可以试试改为粘贴正文');
  } catch (error) {
    handleLinkFailure(error);
  } finally {
    parsing.value = false;
  }
}

/**
 * 链接失败的三种表现（设计 07 §5.5 / §9.3）：
 * - 400（10001）：输入问题，红字挂在输入框下方，保留输入；
 * - 429（10006）：只提示，不产生错误卡；
 * - 其余（12009 / 12008 等）：错误卡 + 重试，并给「改为粘贴正文」出路。
 */
function handleLinkFailure(error: unknown): void {
  const code = errorCodeOf(error);
  const message = errorMessageOf(error, '链接内容暂时无法读取，请改用粘贴正文导入');

  if (code === ErrorCode.ValidationFailed) {
    linkInputError.value = message;
    showToast(message);
    return;
  }
  if (code === ErrorCode.RateLimited) {
    showToast('操作过于频繁，请稍后再试');
    return;
  }
  linkFailureCode.value = code;
  parseError.value = message;
  showToast(message);
}

function retryParse(): void {
  if (mode.value === 'link') void parseLink();
  else void parse();
}

/** 硬要求：失败可一键切换，已粘贴的分享文案原样带到文本分栏，不让用户重抄 */
function switchToText(): void {
  mode.value = 'text';
  text.value = linkText.value;
  resetResult();
  showToast('已切换到粘贴正文，请粘贴笔记正文');
}

function clearLinkInputError(): void {
  linkInputError.value = '';
}

function hideBrokenImage(url: string): void {
  if (!failedImageUrls.value.includes(url)) failedImageUrls.value.push(url);
}

/** 打开大图：从当前可见缩略图里定位，列表做快照，避免预览中途缩略图失效导致索引错位 */
function openImagePreview(url: string): void {
  const images = visibleLinkImages.value;
  if (images.length === 0) return;
  const index = images.indexOf(url);
  previewImages.value = [...images];
  previewIndex.value = index < 0 ? 0 : index;
  previewSwiped = false;
  previewOpen.value = true;
}

function closePreview(): void {
  previewOpen.value = false;
}

/** 左右切换：循环查看，只有一张时按钮不渲染 */
function stepPreview(step: number): void {
  const total = previewImages.value.length;
  if (total <= 1) return;
  previewIndex.value = (previewIndex.value + step + total) % total;
}

function onPreviewTouchStart(event: TouchEvent): void {
  const touch = event.touches[0];
  previewTouchStartX = touch.clientX;
  previewTouchStartY = touch.clientY;
  previewSwiped = false;
}

/** 横向滑动超过 40px 且横向位移大于纵向，才算切换手势（纵向留给页面滚动） */
function onPreviewTouchEnd(event: TouchEvent): void {
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - previewTouchStartX;
  const deltaY = touch.clientY - previewTouchStartY;
  if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
    previewSwiped = true;
    stepPreview(deltaX > 0 ? -1 : 1);
    // 手指抬起后浏览器还会补一次 click：短暂忽略，避免「滑一下就关掉」。
    // 用定时器兜底，防止手势结束时点击没落在浮层上导致标记一直留着。
    window.setTimeout(() => {
      previewSwiped = false;
    }, 400);
  }
}

/** 点浮层任意位置关闭；刚做过切换手势的那次点击不关（否则滑一下就退出） */
function onPreviewClick(): void {
  if (previewSwiped) {
    previewSwiped = false;
    return;
  }
  closePreview();
}

/** 大图同样可能因签名过期失效：直接关掉并说明，不留在浮层里显示破图 */
function onPreviewImageError(): void {
  closePreview();
  showToast('这张图片已失效，请重新解析');
}

function onPreviewKeydown(event: KeyboardEvent): void {
  if (!previewOpen.value) return;
  if (event.key === 'Escape') closePreview();
  else if (event.key === 'ArrowLeft') stepPreview(-1);
  else if (event.key === 'ArrowRight') stepPreview(1);
}

/** 预览打开时锁住页面滚动，关闭后恢复 */
watch(previewOpen, (open) => {
  document.body.style.overflow = open ? 'hidden' : '';
});

onMounted(() => {
  window.addEventListener('keydown', onPreviewKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPreviewKeydown);
  document.body.style.overflow = '';
});

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function confirm(): Promise<void> {
  const parsed = result.value;
  if (!parsed) return;
  if (missingHints.value.length > 0) {
    showToast(`还差：${missingHints.value[0]}`);
    return;
  }

  const input: GuideConfirmInput = {
    keys: [...selectedKeys.value],
    startDate: startDate.value,
    dayCount: dayCount.value,
    travelers: { adults: adults.value, children: children.value, elders: elders.value },
    budgetAmount: Number(budgetAmount.value).toFixed(2),
  };

  confirming.value = true;
  try {
    const confirmed = await confirmGuide(parsed.id, input);
    const condition = confirmed.condition;
    // 草案交给规划页微调后生成；endDate 按天数换算，不能等于 startDate
    const draft: PlanDraft & { dayCount: number; savedAt: number } = {
      destinations: condition.destinations,
      startDate: condition.startDate,
      endDate: addDays(condition.startDate, Math.max(0, condition.dayCount - 1)),
      travelers: {
        adults: condition.travelers.adults,
        children: condition.travelers.children ?? 0,
        elders: condition.travelers.elders ?? 0,
        relation: condition.travelers.relation ?? 'family',
      },
      budgetAmount: condition.budgetAmount,
      prefTags: {
        crowd: condition.prefs?.crowd ?? [],
        interest: condition.prefs?.interest ?? [],
        pace: condition.prefs?.pace ?? [],
        budget: condition.prefs?.budget ?? [],
      },
      mustVisit: condition.mustVisit ?? [],
      anchorPlaces: condition.anchorPlaces ?? [],
      dayCount: condition.dayCount,
      savedAt: Date.now(),
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));

    if (confirmed.dropped.length > 0) {
      showToast(
        `已带入 ${confirmed.accepted.length} 个点位，${confirmed.dropped.length} 个因城市未开通被跳过`,
      );
    } else {
      showToast(`已带入 ${confirmed.accepted.length} 个点位`);
    }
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
  background: var(--zl-bg-page);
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
  background: var(--zl-bg-card);
  color: var(--zl-text-1);
  box-shadow: var(--zl-shadow-sm);
}

.textarea {
  width: 100%;
  padding: 12px;
  border: 1px solid var(--zl-border);
  border-radius: 13px;
  background: var(--zl-bg-card);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  resize: vertical;
  outline: none;
}

.textarea:focus {
  border-color: var(--zl-color-primary);
}

/* 链接分栏是固定 4 行的短输入，禁止拖拽拉伸避免把按钮顶出屏幕 */
.textarea--link {
  resize: none;
}

.hint-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 9px 0 0;
  font-size: 11px;
  color: var(--zl-text-3);
  line-height: 1.6;
}

.hint-row--warn {
  color: var(--zl-color-warning);
}

/* 400（链接无效 / 域名不支持）挂在输入框下方，保留输入 */
.input-error {
  margin: 6px 0 0;
  color: var(--zl-color-danger);
  font-size: 11px;
  line-height: 1.6;
  word-break: break-word;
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

.footnote--legal {
  margin-top: var(--zl-space-4);
}

/* ---------- 解析中 / 失败 ---------- */
.loading {
  margin-top: 16px;
}

.loading__text {
  margin: 10px 0 0;
  text-align: center;
}

.fail {
  margin-top: 16px;
}

.err {
  margin: 0 0 10px;
  color: var(--zl-color-danger);
  font-size: 12px;
  line-height: 1.6;
  word-break: break-word;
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
  background: var(--zl-bg-page);
  color: var(--zl-color-warning);
}

/* 来源卡：仅链接导入，卡内一切内容都不参与提交 */
.source-card {
  margin-bottom: 10px;
}

.source-card__row {
  margin: 0;
  font-size: 12px;
  color: var(--zl-text-2);
  line-height: 1.7;
  word-break: break-word;
}

.source-card__row + .source-card__row {
  margin-top: 2px;
}

/* 横向滚动条自带边界：窄屏下缩略图只在这一行内滑动，不撑破卡片 */
.source-card__thumbs {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
}

.thumb {
  flex: 0 0 auto;
  width: 64px;
  height: 64px;
  padding: 0;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-sm);
  background: var(--zl-bg-page);
  overflow: hidden;
}

.thumb__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.source-card__note {
  margin: 8px 0 0;
  font-size: 10.5px;
  color: var(--zl-text-3);
  line-height: 1.6;
}

/* 顶部警告条 */
.warn-banner {
  padding: 9px 12px;
  margin-bottom: 10px;
  border-radius: 12px;
  background: var(--zl-bg-page);
  border: 1px solid var(--zl-border);
}

.warn-banner__row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  color: var(--zl-color-warning);
  font-size: 11px;
  line-height: 1.7;
}

.warn-banner__row + .warn-banner__row {
  margin-top: 4px;
}

/* 三栏摘要 */
.import-summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 12px;
  margin-bottom: 12px;
  background: var(--zl-bg-card);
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

/* 分组卡 */
.group {
  margin-top: 12px;
}

.group__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.group__title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}

.group__tag {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.group__tag--todo {
  background: var(--zl-bg-page);
  color: var(--zl-text-3);
}

.field {
  padding: 3px 0;
}

.field--row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 0;
}

.field__label {
  font-size: 12px;
  color: var(--zl-text-2);
}

.cities {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.city {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--zl-color-primary);
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
  font-size: 12px;
}

.city--off {
  border-color: var(--zl-border);
  background: var(--zl-bg-page);
  color: var(--zl-text-3);
}

.city em {
  font-style: normal;
  font-size: 10px;
  color: var(--zl-color-warning);
}

.hint-text {
  margin: 6px 0 0;
  font-size: 10.5px;
  color: var(--zl-text-3);
  line-height: 1.6;
}

.empty {
  margin: 8px 0 0;
  line-height: 1.7;
}

.date-input {
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-sm);
  padding: 7px 10px;
  font-size: var(--zl-font-sm);
  color: var(--zl-text-1);
  background: var(--zl-bg-card);
}

.unit {
  color: var(--zl-text-3);
  font-size: var(--zl-font-sm);
}

/* ---------- 点位列表 ---------- */
.place {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--zl-border);
}

.place:last-of-type {
  border-bottom: none;
}

.place--off {
  opacity: 0.55;
}

.place__body {
  flex: 1;
  min-width: 0;
}

.place__name {
  margin: 0 0 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--zl-text-1);
}

.place__tag {
  margin-left: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 400;
}

.place__tag--ok {
  background: var(--zl-color-primary-bg);
  color: var(--zl-color-primary);
}

.place__tag--pending {
  background: var(--zl-bg-page);
  color: var(--zl-color-warning);
}

.place__tag--off {
  background: var(--zl-bg-page);
  color: var(--zl-text-3);
}

.place__min {
  flex: none;
  font-size: 11px;
  color: var(--zl-text-3);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--zl-bg-page);
  border: 1px solid var(--zl-border);
  color: var(--zl-text-2);
  font-size: 11px;
  line-height: 1.6;
}

/* ---------- 图片预览浮层 ---------- */
/* 固定铺满视口并 Teleport 到 body：不受页面容器（含 transform/overflow）影响 */
.preview {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
  /* 接近不透明：0.94 时背后页面文字仍会透出来，看起来像「没盖住」 */
  background: rgba(0, 0, 0, 0.97);
  touch-action: pan-y;
}

.preview__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
}

.preview__index {
  font-size: 12.5px;
  color: rgba(255, 255, 255, 0.82);
  letter-spacing: 0.02em;
}

.preview__close {
  width: 36px;
  height: 36px;
  flex: none;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  display: grid;
  place-items: center;
}

.preview__stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
}

.preview__img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 6px;
}

.preview__nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  display: grid;
  place-items: center;
}

.preview__nav--prev {
  left: 8px;
}

.preview__nav--next {
  right: 8px;
}

.preview__hint {
  margin: 0;
  padding: 8px 0 16px;
  text-align: center;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.58);
}
</style>
