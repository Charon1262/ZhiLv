<template>
  <section class="zl-card trip-map">
    <div class="trip-map__head">
      <span class="trip-map__title">行程地图</span>
      <van-button
        v-if="!expanded"
        class="trip-map__toggle"
        size="small"
        plain
        type="primary"
        @click="expand"
      >
        <span class="trip-map__toggle-label">
          展开地图
          <van-icon name="arrow-down" size="12" />
        </span>
      </van-button>
      <van-button v-else class="trip-map__toggle" size="small" plain type="primary" @click="collapse">
        <span class="trip-map__toggle-label">
          收起
          <van-icon name="arrow-up" size="12" />
        </span>
      </van-button>
    </div>

    <p class="trip-map__summary">{{ summaryText }}</p>

    <!-- 容器常驻（v-show）：收起再展开复用同一 AMap 实例，重建会导致实例与 DOM 失联 -->
    <div v-show="expanded" class="trip-map__body">
      <div class="trip-map__canvas">
        <div ref="canvasEl" class="trip-map__map" />
        <p v-if="phase === 'loading'" class="trip-map__state">地图加载中…</p>
        <div v-else-if="phase === 'failed'" class="trip-map__state">
          <span>地图暂不可用，可继续看时间轴</span>
          <van-button size="mini" plain type="primary" @click="retry">重试</van-button>
        </div>
        <p v-else-if="phase === 'empty'" class="trip-map__state">这份行程暂无可展示的坐标</p>
        <span v-if="phase === 'ready'" class="trip-map__watermark">地图来自高德地图</span>
      </div>
      <p class="trip-map__hint">序号与时间轴顺序一致；点击标记可查看该节点</p>
      <p v-if="missingCount > 0" class="trip-map__miss">
        {{ missingCount }} 个点位暂无坐标，未显示在地图上
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { TripNode } from '@zhilv/contracts';
import {
  isAmapConfigured,
  loadAmap,
  toAmapFailureReason,
  type AmapLoadFailure,
  type AmapMap,
  type AmapMarker,
  type AmapNamespace,
} from '@/utils/amap';

const props = defineProps<{ nodes: TripNode[]; dayCount: number }>();

const emit = defineEmits<{
  select: [nodeId: number];
  expanded: [payload: { pointCount: number; missingCoordCount: number; loadMs: number }];
  loadFailed: [payload: { reason: AmapLoadFailure; host: string }];
}>();

type MapPhase = 'idle' | 'loading' | 'ready' | 'failed' | 'empty';

interface MapPin {
  nodeId: number;
  /** 全局流水号：按 nodes 顺序（天 → 节点），跨天连续，与时间轴阅读顺序一致 */
  seq: number;
  name: string;
  lng: number;
  lat: number;
}

const expanded = ref(false);
const phase = ref<MapPhase>('idle');
const canvasEl = ref<HTMLDivElement | null>(null);

/** AMap 实例不放进响应式系统：Proxy 会破坏 SDK 内部引用 */
let map: AmapMap | null = null;
let settingUp = false;
let expandedReported = false;
/** 已画出的标记指纹，用来判断 nodes 变化是否真的需要重建地图 */
let renderedSignature = '';

/**
 * 只画有坐标的点；序号按 nodes 顺序（天 → 节点）连续编号 1..N，
 * 与时间轴从上到下的阅读顺序一致（原型同款：缺坐标的点不占号）。
 */
const pins = computed<MapPin[]>(() => {
  const result: MapPin[] = [];
  props.nodes.forEach((node) => {
    const coordinate = node.coordinate;
    if (!coordinate) return;
    if (!Number.isFinite(coordinate.lat) || !Number.isFinite(coordinate.lng)) return;
    result.push({
      nodeId: node.id,
      seq: result.length + 1,
      name: node.name,
      lng: coordinate.lng,
      lat: coordinate.lat,
    });
  });
  return result;
});

const pointCount = computed(() => props.nodes.length);
const missingCount = computed(() => pointCount.value - pins.value.length);

const summaryText = computed(() => {
  const base = `${props.dayCount} 天 · ${pointCount.value} 个点位`;
  return missingCount.value > 0 ? `${base} · ${missingCount.value} 个点位暂无坐标` : base;
});

function expand(): void {
  expanded.value = true;
  // 已出图或已判定无可画坐标：仅切换显示，不重复加载
  if (phase.value === 'ready' || phase.value === 'empty') return;
  void setupMap();
}

function collapse(): void {
  expanded.value = false;
}

function retry(): void {
  void setupMap();
}

async function setupMap(): Promise<void> {
  if (settingUp) return;
  settingUp = true;
  try {
    // 无 Key 直接判失败：不必插入一个注定鉴权不通过的 script
    if (!isAmapConfigured()) {
      fail('key');
      return;
    }
    if (pins.value.length === 0) {
      phase.value = 'empty';
      return;
    }

    phase.value = 'loading';
    const startedAt = performance.now();
    const amap = await loadAmap();

    // 必须等 v-show 展开生效：容器若仍是 display:none，建出来的地图尺寸为 0
    await nextTick();
    const container = canvasEl.value;
    if (!container) {
      fail('load');
      return;
    }

    destroyMap();
    map = new amap.Map(container, { zoom: 12, viewMode: '2D' });
    addMarkers(amap, map);
    renderedSignature = pinSignature();
    phase.value = 'ready';
    reportExpanded(startedAt);
  } catch (error) {
    fail(toAmapFailureReason(error));
  } finally {
    settingUp = false;
  }
}

function addMarkers(amap: AmapNamespace, target: AmapMap): void {
  const markers: AmapMarker[] = pins.value.map((pin) => {
    const marker = new amap.Marker({
      position: [pin.lng, pin.lat],
      content: `<div class="trip-map__pin">${pin.seq}</div>`,
      // 名称走 title 选项，不拼进 HTML，避免点位名里的字符破坏标记结构
      title: pin.name,
      anchor: 'center',
    });
    marker.on('click', () => emit('select', pin.nodeId));
    return marker;
  });

  if (markers.length === 0) return;
  target.add(markers);
  target.setFitView();
}

function fail(reason: AmapLoadFailure): void {
  destroyMap();
  phase.value = 'failed';
  emit('loadFailed', { reason, host: window.location.host });
}

function destroyMap(): void {
  if (map) {
    map.destroy();
    map = null;
  }
  // 失败或重建时清掉 SDK 可能残留的 DOM
  canvasEl.value?.replaceChildren();
}

function reportExpanded(startedAt: number): void {
  // 仅首次成功展开上报一次（09 §6.1），收起再展开不重复
  if (expandedReported) return;
  expandedReported = true;
  emit('expanded', {
    pointCount: pointCount.value,
    missingCoordCount: missingCount.value,
    loadMs: Math.round(performance.now() - startedAt),
  });
}

function pinSignature(): string {
  return pins.value
    .map((pin) => `${pin.nodeId}|${pin.seq}|${pin.lng}|${pin.lat}|${pin.name}`)
    .join(';');
}

// 编辑行程会换掉 nodes 数组，标记要跟着重建，否则序号与节点对不上；
// 但改预算、转交成员这类刷新也会换数组，指纹没变就不重建，免得地图白闪一次
watch(
  () => props.nodes,
  () => {
    if (!expanded.value || phase.value !== 'ready') return;
    if (pinSignature() === renderedSignature) return;
    void setupMap();
  },
);

onBeforeUnmount(() => {
  destroyMap();
});
</script>

<style scoped>
.trip-map__head {
  display: flex;
  align-items: center;
  gap: var(--zl-space-2);
}

.trip-map__title {
  font-size: var(--zl-font-sm);
  font-weight: 600;
  color: var(--zl-text-1);
}

.trip-map__toggle {
  flex: none;
  margin-left: auto;
}

.trip-map__toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.trip-map__summary {
  margin: var(--zl-space-1) 0 0;
  font-size: var(--zl-font-xs);
  line-height: 1.5;
  color: var(--zl-text-3);
}

.trip-map__body {
  margin-top: var(--zl-space-3);
}

.trip-map__canvas {
  position: relative;
  height: 180px;
  overflow: hidden;
  border: 1px solid var(--zl-border);
  border-radius: var(--zl-radius-md);
  background: var(--zl-bg-page);
}

.trip-map__map {
  position: absolute;
  inset: 0;
}

.trip-map__state {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--zl-space-2);
  margin: 0;
  padding: var(--zl-space-3);
  text-align: center;
  font-size: var(--zl-font-xs);
  line-height: 1.6;
  color: var(--zl-text-2);
  background: var(--zl-bg-page);
}

.trip-map__watermark {
  position: absolute;
  right: var(--zl-space-2);
  bottom: var(--zl-space-1);
  padding: 0 var(--zl-space-1);
  border-radius: var(--zl-radius-sm);
  background: var(--zl-bg-card);
  font-size: var(--zl-font-xs);
  line-height: 1.5;
  color: var(--zl-text-3);
  pointer-events: none;
}

/* 标记的 DOM 由 SDK 注入，拿不到 scoped 属性，必须用 :deep 下发样式 */
.trip-map__canvas :deep(.trip-map__pin) {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 2px solid var(--zl-bg-card);
  border-radius: var(--zl-radius-full);
  background: var(--zl-color-primary);
  color: var(--zl-text-inverse);
  font-size: var(--zl-font-xs);
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  box-shadow: var(--zl-shadow-sm);
}

.trip-map__canvas :deep(.trip-map__pin:active) {
  background: var(--zl-color-primary-light);
}

.trip-map__hint {
  margin: var(--zl-space-2) 0 0;
  font-size: var(--zl-font-xs);
  line-height: 1.5;
  color: var(--zl-text-3);
}

.trip-map__miss {
  margin: var(--zl-space-1) 0 0;
  font-size: var(--zl-font-xs);
  line-height: 1.5;
  color: var(--zl-text-3);
}

@media print {
  .trip-map {
    display: none !important;
  }
}
</style>
