/**
 * 高德地图 JS API 2.0 的按需加载（09 §4.4 / §8）。
 *
 * 为什么手写 script 注入而不是引入 loader 包：整个功能只需要「地图 + 标记」两个类，
 * 引一个依赖不值当；而且这里要自己控制超时与失败分类，才能对上产品要的降级文案。
 *
 * 密钥：前端只带 Web 端(JS API) Key（公开配置 + 控制台域名白名单）。
 * 首期不使用服务类插件，因此不配置安全密钥（见 09 §8 与 §13 U1）。
 */

/** 失败原因，直接对应埋点 map_load_failed 的 reason 字段 */
export type AmapLoadFailure = 'key' | 'load' | 'timeout';

/** 脚本与地图初始化共用的超时预算 */
const SCRIPT_TIMEOUT_MS = 10_000;

export class AmapLoadError extends Error {
  readonly reason: AmapLoadFailure;

  constructor(reason: AmapLoadFailure) {
    super(`高德地图加载失败: ${reason}`);
    this.name = 'AmapLoadError';
    this.reason = reason;
  }
}

/* 只声明本功能用到的 API，避免为了一个地图卡引入整包类型 */

export interface AmapMarkerOptions {
  position: [number, number];
  content?: string;
  title?: string;
  anchor?: string;
  offset?: [number, number];
}

export interface AmapMarker {
  on(event: 'click', handler: () => void): void;
  setMap(map: AmapMap | null): void;
}

export interface AmapMapOptions {
  zoom?: number;
  viewMode?: '2D' | '3D';
}

export interface AmapMap {
  add(overlays: AmapMarker | AmapMarker[]): void;
  setFitView(): void;
  destroy(): void;
}

export interface AmapNamespace {
  Map: new (container: HTMLElement, options?: AmapMapOptions) => AmapMap;
  Marker: new (options: AmapMarkerOptions) => AmapMarker;
}

declare global {
  interface Window {
    AMap?: AmapNamespace;
  }
}

let pending: Promise<AmapNamespace> | null = null;

/** 未配置 Key 时整个地图卡不加载 SDK，直接走「配置缺失」降级 */
export function isAmapConfigured(): boolean {
  return Boolean(import.meta.env.VITE_AMAP_JS_KEY);
}

/** 同一个页面上多次展开复用同一个加载中的 Promise，不重复插 script */
export function loadAmap(): Promise<AmapNamespace> {
  if (typeof window !== 'undefined' && window.AMap) {
    return Promise.resolve(window.AMap);
  }
  if (pending) return pending;

  const key = import.meta.env.VITE_AMAP_JS_KEY;
  if (!key) return Promise.reject(new AmapLoadError('key'));

  pending = new Promise<AmapNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;
    script.async = true;

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new AmapLoadError('timeout'));
    }, SCRIPT_TIMEOUT_MS);

    const cleanup = (): void => {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
    };

    script.onload = () => {
      cleanup();
      if (window.AMap) resolve(window.AMap);
      else reject(new AmapLoadError('load'));
    };
    script.onerror = () => {
      cleanup();
      reject(new AmapLoadError('load'));
    };

    document.head.append(script);
  }).finally(() => {
    // 失败后允许用户点「重试」再来一次；成功时 window.AMap 已就绪，不走这里
    pending = null;
  });

  return pending;
}

/** 把任意异常归类成埋点可用的 reason，避免把 Error 对象丢进埋点 */
export function toAmapFailureReason(error: unknown): AmapLoadFailure {
  return error instanceof AmapLoadError ? error.reason : 'load';
}
