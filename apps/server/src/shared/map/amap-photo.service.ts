import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** 单次取图上限：详情页图集最多展示 6 张（设计 08 §5） */
export const PHOTO_LIMIT = 6;

export interface AmapPhoto {
  /** 高德给的图片说明，可能为空 */
  title: string | null;
  /** 图片直链，仅用于本次渲染 */
  url: string;
}

export interface PhotoQuery {
  poiId: number;
  name: string;
  /** 高德城市名（如「上海市」），名称检索时作为 region */
  cityName: string;
  /** 高德 POI id；有值时走 ID 检索，命不中再退回名称检索 */
  vendorRef: string | null;
}

interface AmapPhotoBody {
  status?: string;
  info?: string;
  infocode?: string;
  pois?: Array<{
    photos?: Array<{ title?: string; url?: string }>;
  }>;
}

/**
 * 高德 POI 图片（只展示，不存储）。
 *
 * 合规依据：《高德地图开放平台服务协议》3.5 规定不得直接存储、缓存或抓取服务数据与图片，
 * 4.6 规定交互数据归高德所有。因此本服务：
 *   - 不注入 Redis、不写库、不转存 MinIO；
 *   - 每次调用都真实请求，绝不复用上一次结果；
 *   - 任何失败都返回空数组，由调用方降级为自有封面或占位，而不是让详情页报错。
 */
@Injectable()
export class AmapPhotoService {
  private readonly logger = new Logger(AmapPhotoService.name);
  private readonly key: string;
  private readonly enabled: boolean;
  /** 列表/时间轴的批量封面开关（AMAP_PHOTO_LIST_ENABLED）：配额吃紧时可单独关掉，不影响详情页 */
  private readonly listAllowed: boolean;
  private readonly timeoutMs: number;
  /** 相邻两次请求的最小间隔（毫秒），由 AMAP_PHOTO_QPS 折算 */
  private readonly minIntervalMs: number;

  /** 下一次允许发起请求的时间戳；简单地「限速不排队」，超限直接弃图 */
  private nextAllowedAt = 0;
  /** 失败日志节流：60 秒内同类只记一条，避免个人 Key 超限时刷屏 */
  private lastWarnAt = 0;

  constructor(config: ConfigService) {
    this.key = config.get<string>('AMAP_KEY') ?? '';
    this.enabled = (config.get<string>('AMAP_PHOTO_ENABLED') ?? 'true') !== 'false';
    this.listAllowed = (config.get<string>('AMAP_PHOTO_LIST_ENABLED') ?? 'true') !== 'false';
    const qps = Number(config.get<string>('AMAP_PHOTO_QPS') ?? '3');
    this.minIntervalMs = Number.isFinite(qps) && qps > 0 ? Math.ceil(1000 / qps) : 334;
    const timeout = Number(config.get<string>('AMAP_PHOTO_TIMEOUT_MS') ?? '1200');
    this.timeoutMs = Number.isFinite(timeout) && timeout >= 300 ? timeout : 1200;
  }

  get configured(): boolean {
    return this.enabled && this.key.trim().length > 0;
  }

  /** 批量封面（城市列表、行程时间轴）是否可用；详情页只看 configured */
  get listEnabled(): boolean {
    return this.configured && this.listAllowed;
  }

  /**
   * 取点位图片；最多 limit 张。
   * 未配置 Key、开关关闭、超时、无图、接口报错——一律返回 []。
   *
   * options.wait：命中限速时是「放弃」还是「排队等」。
   * 详情页必须立刻返回，所以默认放弃；行程封面是一次批量请求，等一两秒比少几张图好。
   */
  async fetchPhotos(
    query: PhotoQuery,
    limit = PHOTO_LIMIT,
    options: { wait?: boolean } = {},
  ): Promise<AmapPhoto[]> {
    if (!this.configured || limit <= 0) return [];
    if (!(await this.acquire(options.wait === true))) return [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const url = this.buildUrl(query);
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        this.warnThrottled(query.poiId, `HTTP ${response.status}`);
        return [];
      }

      const body = (await response.json()) as AmapPhotoBody;
      if (body.status !== '1') {
        this.warnThrottled(query.poiId, `${body.infocode ?? ''} ${body.info ?? ''}`.trim());
        return [];
      }

      return normalizePhotos(body.pois?.[0]?.photos, limit);
    } catch (error) {
      // 超时、DNS、TLS 等一律降级；不区分原因，避免把内部细节带进日志
      this.warnThrottled(query.poiId, (error as Error).name || 'request_failed');
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  /** 取图片 URL：vendorRef 是高德 POI id 时走 ID 检索（精确），否则退回名称检索 */
  private buildUrl(query: PhotoQuery): string {
    const vendorRef = query.vendorRef?.trim() ?? '';
    if (isAmapPoiId(vendorRef)) {
      return (
        `https://restapi.amap.com/v5/place/detail?key=${this.key}` +
        `&id=${encodeURIComponent(vendorRef)}` +
        `&show_fields=photos`
      );
    }

    return (
      `https://restapi.amap.com/v5/place/text?key=${this.key}` +
      `&keywords=${encodeURIComponent(query.name)}` +
      `&region=${encodeURIComponent(query.cityName)}` +
      `&city_limit=true&show_fields=photos&page_size=1`
    );
  }

  /**
   * 令牌桶的简化版。
   * - 默认（wait=false）：超过限速直接放弃本次取图，不排队 —— 详情页不能被拖慢；
   * - wait=true：等到下一个可请求窗口再发 —— 批量取封面场景，宁可慢一两秒也别少图。
   */
  private async acquire(wait: boolean): Promise<boolean> {
    const now = Date.now();
    const waitMs = this.nextAllowedAt - now;
    if (waitMs > 0) {
      if (!wait) return false;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    this.nextAllowedAt = Date.now() + this.minIntervalMs;
    return true;
  }

  /** 失败日志里只记 poiId 与原因；绝不打印带 key 的 URL */
  private warnThrottled(poiId: number, reason: string): void {
    const now = Date.now();
    if (now - this.lastWarnAt < 60_000) return;
    this.lastWarnAt = now;
    this.logger.warn(`高德图片获取失败 poi=${poiId}（60 秒内同类只记录一次）：${reason}`);
  }
}

/**
 * 高德 POI id 形如 `B023B0A0F1`：大写字母+数字，长度 ≥ 8。
 * vendor_ref 在演示数据里可能是 `seed-sz-01` 这类占位值，直接拿去 ID 检索只会白耗一次配额，
 * 所以这里做形状校验，不像就退回名称检索。
 */
function isAmapPoiId(value: string): boolean {
  return /^[A-Z0-9]{8,}$/.test(value);
}

/**
 * 只接受 https 直链。
 * 高德部分图片以 http 下发，但自家 CDN 支持 https（实测 200），因此对这几个域升级协议；
 * 其它域名的 http 图片直接丢弃——页面上混用 http 资源会被浏览器判为混合内容。
 */
const HTTPS_PHOTO_HOSTS = ['store.is.autonavi.com'];

function normalizePhotoUrl(raw: string): string | null {
  const url = raw.trim();
  if (url.startsWith('https://')) return url;
  if (!url.startsWith('http://')) return null;

  const host = url.slice('http://'.length).split(/[/?#]/)[0]?.toLowerCase() ?? '';
  if (!HTTPS_PHOTO_HOSTS.includes(host)) return null;
  return `https://${url.slice('http://'.length)}`;
}

function normalizePhotos(
  photos: Array<{ title?: string; url?: string }> | undefined,
  limit: number,
): AmapPhoto[] {
  if (!photos?.length) return [];

  const result: AmapPhoto[] = [];
  for (const photo of photos) {
    if (result.length >= limit) break;
    const url = typeof photo.url === 'string' ? normalizePhotoUrl(photo.url) : null;
    if (!url) continue;
    const title = typeof photo.title === 'string' ? photo.title.trim() : '';
    result.push({ title: title || null, url });
  }
  return result;
}
