<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="photo-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      @click="onBackdropClick"
    >
      <div class="photo-viewer__bar">
        <span class="photo-viewer__index">{{ index + 1 }} / {{ images.length }}</span>
        <button type="button" class="photo-viewer__close" aria-label="关闭预览" @click.stop="close">
          <van-icon name="cross" size="20" />
        </button>
      </div>

      <div
        class="photo-viewer__stage"
        @touchstart.passive="onTouchStart"
        @touchend="onTouchEnd"
      >
        <img
          v-if="current"
          :key="current"
          :src="current"
          :alt="alt || '图片预览'"
          class="photo-viewer__img"
          referrerpolicy="no-referrer"
          @error="onImageError"
        />
      </div>

      <template v-if="images.length > 1">
        <button
          type="button"
          class="photo-viewer__nav photo-viewer__nav--prev"
          aria-label="上一张"
          @click.stop="step(-1)"
        >
          <van-icon name="arrow-left" size="22" />
        </button>
        <button
          type="button"
          class="photo-viewer__nav photo-viewer__nav--next"
          aria-label="下一张"
          @click.stop="step(1)"
        >
          <van-icon name="arrow" size="22" />
        </button>
      </template>

      <p class="photo-viewer__hint">点任意处或右上角关闭 · 左右切换</p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';

/**
 * 自绘图片预览浮层。
 * 不用 Vant 的 showImagePreview：它默认 closeable=false、滑动容器铺满全屏，
 * 只有恰好点中图片才能关闭，出口不明确。这里保证「点任意处 / Esc / 关闭按钮」都能退出。
 */
const props = defineProps<{
  open: boolean;
  images: string[];
  startIndex?: number;
  alt?: string;
}>();

const emit = defineEmits<{ close: []; error: [url: string] }>();

const index = ref(0);
const current = computed(() => props.images[index.value] ?? '');

/** 滑动起点与「本次手势已切换过」标记，避免滑动后又触发一次点击关闭 */
let touchStartX = 0;
let touchStartY = 0;
let swiped = false;

watch(
  () => props.open,
  (open) => {
    if (open) {
      const start = props.startIndex ?? 0;
      index.value = Math.min(Math.max(start, 0), Math.max(props.images.length - 1, 0));
      window.addEventListener('keydown', onKeydown);
    } else {
      window.removeEventListener('keydown', onKeydown);
    }
  },
);

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

function close(): void {
  emit('close');
}

function step(delta: number): void {
  const total = props.images.length;
  if (total === 0) return;
  index.value = (index.value + delta + total) % total;
}

function onBackdropClick(): void {
  if (swiped) {
    swiped = false;
    return;
  }
  close();
}

function onImageError(): void {
  emit('error', current.value);
  close();
}

function onTouchStart(event: TouchEvent): void {
  const touch = event.touches[0];
  if (!touch) return;
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
  swiped = false;
}

function onTouchEnd(event: TouchEvent): void {
  const touch = event.changedTouches[0];
  if (!touch) return;
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;
  // 横向位移明显大于纵向才认为是切图，避免误判为点击
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
    step(dx > 0 ? -1 : 1);
    swiped = true;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return;
  if (event.key === 'Escape') close();
  else if (event.key === 'ArrowLeft') step(-1);
  else if (event.key === 'ArrowRight') step(1);
}
</script>

<style scoped>
.photo-viewer {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 12, 18, 0.94);
}

.photo-viewer__bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px var(--zl-space-4);
  color: rgba(255, 255, 255, 0.9);
  font-size: 12px;
}

.photo-viewer__close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

.photo-viewer__stage {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  padding: 0 8px;
}

.photo-viewer__img {
  max-width: 100%;
  max-height: 78vh;
  object-fit: contain;
  border-radius: 8px;
}

.photo-viewer__nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

.photo-viewer__nav--prev {
  left: 10px;
}

.photo-viewer__nav--next {
  right: 10px;
}

.photo-viewer__hint {
  position: absolute;
  bottom: calc(18px + env(safe-area-inset-bottom, 0px));
  left: 0;
  right: 0;
  z-index: 2;
  margin: 0;
  text-align: center;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.62);
}
</style>
