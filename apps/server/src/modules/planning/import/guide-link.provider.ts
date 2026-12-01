import { Injectable } from '@nestjs/common';
import { LINK_FETCH_TIMEOUT_MS, MAX_NOTE_HTML_BYTES, MOBILE_USER_AGENT } from './guide-link.parser';

/**
 * 小红书页面外呼（设计 07 §5.1 / §5.2）。
 * 这里是整个链路唯一「碰外网」的地方：只向白名单域发一次 GET，不重试、不带 Cookie、不带用户身份。
 * 反爬策略变化时只需替换本实现，上层（`guide-link.service`）不感知。
 */

/** 分享文案上限，与契约 `link` 字段一致（§5.4） */
const MAX_SHARE_TEXT_CHARS = 4_000;

/**
 * 按 §5.1 的顺序取第一个命中的链接。
 * 正则只负责「不吞掉后续句子」，真正的边界由 `TRAILING_PUNCTUATION` 清洗决定，两处必须一起维护。
 */
const SHARE_URL_PATTERNS: readonly RegExp[] = [
  /https?:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|note)\/[A-Za-z0-9]+[^\s，。！,]*/,
  /https?:\/\/xhslink\.com\/[A-Za-z0-9/_-]+/,
  /xhslink\.com\/[A-Za-z0-9/_-]+/,
];

/** 尾随的中英文标点与空白不属于链接，剥不掉就会拼出一个 404 的 URL */
const TRAILING_PUNCTUATION = /[,，。！？；、：!?;:()（）【】「」《》"'“”‘’\s]+$/;

/** 只允许小红书主域与短链域；子域仅限 `*.xiaohongshu.com`（防 SSRF，§5.2） */
const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'xiaohongshu.com',
  'www.xiaohongshu.com',
  'xhslink.com',
]);

const ALLOWED_SUBDOMAIN_SUFFIX = '.xiaohongshu.com';

/** 抓取失败的内部分类，只用于日志与埋点，不返回前端（§5.5） */
export type GuideLinkFailureReason =
  | 'link_not_found'
  | 'unsupported_host'
  | 'unsafe_redirect'
  | 'unreachable'
  | 'note_unavailable'
  | 'token_unusable'
  | 'empty_content';

/** 抓取链路的内部异常；对外文案由 `guide-link.service` 按 reason 映射 */
export class GuideLinkError extends Error {
  readonly reason: GuideLinkFailureReason;

  constructor(reason: GuideLinkFailureReason, message: string) {
    super(message);
    this.name = 'GuideLinkError';
    this.reason = reason;
  }
}

/**
 * 从用户粘贴的整段分享文案里取出小红书链接。
 * 用户在小红书点「分享 → 复制链接」拿到的是「标题 + 短链」整段文案，因此必须能从中捞 URL。
 */
export function extractShareUrl(raw: string): string | null {
  if (!raw) return null;
  // 分享文案上限 4000 字符，超长部分不参与匹配，避免超长输入拖慢正则
  const text = raw.length > MAX_SHARE_TEXT_CHARS ? raw.slice(0, MAX_SHARE_TEXT_CHARS) : raw;

  for (const pattern of SHARE_URL_PATTERNS) {
    const matched = pattern.exec(text);
    if (!matched) continue;
    const cleaned = cleanCandidate(matched[0]);
    if (cleaned) return cleaned;
  }
  return null;
}

/** 域名白名单：严格等值或 `*.xiaohongshu.com`，其余（含内网、伪造后缀）一律拒绝 */
export function isAllowedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return ALLOWED_HOSTS.has(host) || host.endsWith(ALLOWED_SUBDOMAIN_SUFFIX);
}

@Injectable()
export class GuideLinkProvider {
  /**
   * 取笔记页 HTML：移动 UA + 8s 超时 + 2MB 上限 + 跟随跳转后复检域名。
   * 不发送任何 Cookie（§4 变体 E 验证：无 Cookie 也能读到公开笔记）。
   */
  async fetchNoteHtml(url: string): Promise<{ html: string; finalUrl: string }> {
    const target = parseAllowedUrl(url);
    if (!target) {
      throw new GuideLinkError('unsupported_host', '链接域名不在白名单内');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LINK_FETCH_TIMEOUT_MS);
    try {
      const response = await this.request(target, controller.signal);

      // 短链会 302 到笔记页，最终地址必须仍在白名单内，防开放重定向把服务端带去内网
      const finalUrl = response.url || target.toString();
      const finalHost = readHostname(finalUrl);
      if (!finalHost || !isAllowedHost(finalHost)) {
        throw new GuideLinkError('unsafe_redirect', '链接跳转到了不受支持的域名');
      }

      if (!response.ok) {
        // 404/410 是「笔记不存在」这一类可解释的失败，其余非 2xx 归为「链接打不开」
        const reason: GuideLinkFailureReason =
          response.status === 404 || response.status === 410 ? 'note_unavailable' : 'unreachable';
        throw new GuideLinkError(reason, `页面返回 ${response.status}`);
      }

      const html = await readLimitedText(response);
      return { html, finalUrl };
    } finally {
      clearTimeout(timer);
    }
  }

  private async request(target: URL, signal: AbortSignal): Promise<Response> {
    try {
      return await fetch(target.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          'User-Agent': MOBILE_USER_AGENT,
        },
      });
    } catch (error) {
      // 超时（AbortError）与网络失败对外都是「链接打开失败」，不重试（§5.2）
      throw new GuideLinkError('unreachable', describeFetchError(error));
    }
  }
}

/** 清洗候选链接：剥尾随标点 → 补协议 → 校验长度与域名 */
function cleanCandidate(candidate: string): string | null {
  const stripped = candidate.replace(TRAILING_PUNCTUATION, '');
  if (!stripped) return null;

  const withProtocol = /^https?:\/\//i.test(stripped) ? stripped : `https://${stripped}`;
  if (withProtocol.length > MAX_SHARE_TEXT_CHARS) return null;

  const parsed = parseAllowedUrl(withProtocol);
  return parsed ? parsed.toString() : null;
}

function parseAllowedUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return isAllowedHost(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

function readHostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** 流式读取响应体，超过 2MB 立即中止：不能先 toString 再判长度，那样内存已经爆了 */
async function readLimitedText(response: Response): Promise<string> {
  const body = response.body;
  if (!body) return '';

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > MAX_NOTE_HTML_BYTES) {
        await reader.cancel();
        throw new GuideLinkError('unreachable', '页面体积超过 2MB 上限');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof GuideLinkError) throw error;
    // 读流阶段也可能被超时中断
    throw new GuideLinkError('unreachable', describeFetchError(error));
  }

  return new TextDecoder('utf-8').decode(concatChunks(chunks, total));
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/** 只保留失败分类所需的信息，不把第三方返回内容带进日志 */
function describeFetchError(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return `抓取超时（${LINK_FETCH_TIMEOUT_MS}ms）`;
  }
  return error instanceof Error ? error.message : '网络请求失败';
}
