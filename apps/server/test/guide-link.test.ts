import { HttpException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LINK_FETCH_TIMEOUT_MS,
  MAX_NOTE_HTML_BYTES,
  MAX_NOTE_TEXT_CHARS,
  cleanNoteText,
  parseNoteState,
} from '../src/modules/planning/import/guide-link.parser';
import {
  extractShareUrl,
  isAllowedHost,
  resolveShareLink,
  GuideLinkProvider,
} from '../src/modules/planning/import/guide-link.provider';
import { GuideLinkService } from '../src/modules/planning/import/guide-link.service';

/**
 * 链接导入的抓取链路（设计 07 §15）。
 * 全程不联网、不连库：外呼一律 `vi.stubGlobal('fetch', …)`，页面用脱敏 fixture。
 */

const FIXTURE_HTML = readFileSync(
  fileURLToPath(new URL('./fixtures/xhs-note-state.html', import.meta.url)),
  'utf8',
);

const NOTE_ID = '0123456789abcdef01234567';
const NOTE_TITLE = '测试笔记标题（结构样例）';
const NOTE_AUTHOR = '测试作者';
/** 与设计 §7 的请求样本同形：带 xsec_token 的分享长链（token 为占位值，不联网） */
const NOTE_URL = `https://www.xiaohongshu.com/discovery/item/${NOTE_ID}?source=webshare&xhsshare=pc_web&xsec_token=TESTTOKEN0000000000000000000000000000000000=&xsec_source=pc_share`;
/** 小红书「分享 → 复制链接」拿到的整段文案 */
const SHARE_TEXT = `62 【${NOTE_TITLE} - ${NOTE_AUTHOR} | 小红书】 😆 ZxEiQEF30nzjIUS 😆 ${NOTE_URL}`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('extractShareUrl', () => {
  it('从整段分享文案里取出笔记长链', () => {
    expect(extractShareUrl(SHARE_TEXT)).toBe(NOTE_URL);
  });

  it('支持带协议的短链', () => {
    expect(extractShareUrl('https://xhslink.com/a/AbCdEf12')).toBe(
      'https://xhslink.com/a/AbCdEf12',
    );
  });

  it('无协议短链补 https://', () => {
    expect(extractShareUrl('看看这个 xhslink.com/a/AbCdEf12')).toBe(
      'https://xhslink.com/a/AbCdEf12',
    );
  });

  it('没有链接时返回 null', () => {
    expect(extractShareUrl('今天天气不错，想去西湖逛逛')).toBeNull();
    expect(extractShareUrl('')).toBeNull();
  });

  it('剥掉尾随的中英文标点与空白', () => {
    expect(extractShareUrl('https://xhslink.com/a/AbCdEf12，复制打开小红书')).toBe(
      'https://xhslink.com/a/AbCdEf12',
    );
    expect(extractShareUrl(`打开看看：${NOTE_URL}？`)).toBe(NOTE_URL);
    expect(extractShareUrl(`${NOTE_URL}。 `)).toBe(NOTE_URL);
    expect(extractShareUrl('（https://xhslink.com/a/AbCdEf12）')).toBe(
      'https://xhslink.com/a/AbCdEf12',
    );
  });

  it('非白名单域名的链接不会被当成小红书链接', () => {
    expect(extractShareUrl('https://example.com/x')).toBeNull();
  });

  it('手机 App 新版分享链（xhslink.cn）也能取出', () => {
    expect(extractShareUrl('https://xhslink.cn/o/9IIyc17Zrmc')).toBe(
      'https://xhslink.cn/o/9IIyc17Zrmc',
    );
  });

  it('手机分享文案的排布（标题 + 正文开头 + 链接 + 复制提示）也能取出', () => {
    const mobileShare =
      '杭州三日游攻略 Day1 把西湖吃透，Day2 灵隐+茶村，Da... https://xhslink.cn/o/9IIyc17Zrmc 复制这段话，打开【小红书】就能找到对应笔记。';
    expect(extractShareUrl(mobileShare)).toBe('https://xhslink.cn/o/9IIyc17Zrmc');
  });

  it('无协议的 xhslink.cn 同样补 https://', () => {
    expect(extractShareUrl('看看这个 xhslink.cn/o/9IIyc17Zrmc 就行')).toBe(
      'https://xhslink.cn/o/9IIyc17Zrmc',
    );
  });

  it('小红书子域（m./www.）的笔记页也接受', () => {
    expect(extractShareUrl('https://m.xiaohongshu.com/explore/0123456789abcdef01234567')).toBe(
      'https://m.xiaohongshu.com/explore/0123456789abcdef01234567',
    );
  });
});

describe('resolveShareLink', () => {
  it('拿到笔记链接时返回 url', () => {
    expect(resolveShareLink('来 https://xhslink.cn/o/9IIyc17Zrmc 看看')).toEqual({
      url: 'https://xhslink.cn/o/9IIyc17Zrmc',
    });
  });

  it('完全没有链接时返回 link_not_found', () => {
    expect(resolveShareLink('今天天气不错')).toEqual({ reason: 'link_not_found' });
    expect(resolveShareLink('')).toEqual({ reason: 'link_not_found' });
  });

  it('别的站点链接返回 unsupported_host', () => {
    expect(resolveShareLink('https://example.com/x')).toEqual({ reason: 'unsupported_host' });
  });

  it('小红书主页/搜索页返回 not_a_note_link（不是笔记页）', () => {
    expect(resolveShareLink('https://www.xiaohongshu.com/user/profile/abc123')).toEqual({
      reason: 'not_a_note_link',
    });
    expect(resolveShareLink('https://www.xiaohongshu.com/search_result?keyword=杭州')).toEqual({
      reason: 'not_a_note_link',
    });
  });
});

describe('isAllowedHost', () => {
  it('小红书主域、短链域（.com/.cn）与子域通过', () => {
    expect(isAllowedHost('xiaohongshu.com')).toBe(true);
    expect(isAllowedHost('www.xiaohongshu.com')).toBe(true);
    expect(isAllowedHost('xhslink.com')).toBe(true);
    expect(isAllowedHost('xhslink.cn')).toBe(true);
    expect(isAllowedHost('www.xhslink.cn')).toBe(true);
    expect(isAllowedHost('edith.xiaohongshu.com')).toBe(true);
    expect(isAllowedHost('HOST.XHSLINK.CN')).toBe(true);
  });

  it('伪造后缀、内网与其它域名一律拒绝', () => {
    expect(isAllowedHost('evil-xiaohongshu.com')).toBe(false);
    expect(isAllowedHost('xiaohongshu.com.evil.com')).toBe(false);
    expect(isAllowedHost('xhslink.cn.evil.com')).toBe(false);
    expect(isAllowedHost('xhslink.com.cn')).toBe(false);
    expect(isAllowedHost('127.0.0.1')).toBe(false);
    expect(isAllowedHost('localhost')).toBe(false);
    expect(isAllowedHost('')).toBe(false);
  });
});

describe('parseNoteState', () => {
  it('从真实笔记页状态里取出标题、正文、作者与图片', () => {
    const note = parseNoteState(FIXTURE_HTML);
    expect(note).not.toBeNull();
    if (!note) return;

    expect(note.title).toBe(NOTE_TITLE);
    expect(note.desc.length).toBeGreaterThan(100);
    expect(note.author).toBe(NOTE_AUTHOR);
    expect(note.noteId).toBe(NOTE_ID);
    expect(note.images.length).toBeGreaterThanOrEqual(1);
    expect(note.images.length).toBeLessThanOrEqual(15);
    expect(note.images.every((url) => url.startsWith('https://'))).toBe(true);
    expect(new Set(note.images).size).toBe(note.images.length);
  });

  it('页面没有 __INITIAL_STATE__ 时返回 null', () => {
    expect(parseNoteState('<html><body>请先登录</body></html>')).toBeNull();
  });

  it('noteData.data 为空（笔记不存在）时返回 null', () => {
    const html = `<script>window.__INITIAL_STATE__={"noteData":{"data":{}}}</script>`;
    expect(parseNoteState(html)).toBeNull();
  });

  it('title 或 desc 为空时返回 null', () => {
    const noDesc = `<script>window.__INITIAL_STATE__={"noteData":{"data":{"noteData":{"title":"标题","desc":"   "}}}}</script>`;
    expect(parseNoteState(noDesc)).toBeNull();
    const noTitle = `<script>window.__INITIAL_STATE__={"noteData":{"data":{"noteData":{"desc":"正文"}}}}</script>`;
    expect(parseNoteState(noTitle)).toBeNull();
  });

  it('容忍 undefined 字面量（页面内嵌状态不是严格 JSON）', () => {
    const html = `<script>window.__INITIAL_STATE__={"noteData":{"data":{"noteData":{"title":"标题","desc":"正文","extra":undefined,"extra2":undefined}}}}</script>`;
    const note = parseNoteState(html);
    expect(note?.title).toBe('标题');
    expect(note?.desc).toBe('正文');
    expect(note?.author).toBeNull();
    expect(note?.noteId).toBeNull();
    expect(note?.images).toEqual([]);
  });

  it('整体 JSON 不合法时退化为 noteData 括号配平扫描', () => {
    // before 段是非法 JSON，只有 noteData 那段可以单独 parse；正文里的花括号不能被当成结构
    const html = `<script>window.__INITIAL_STATE__={"before":{oops},"noteData":{"data":{"noteData":{"title":"标题","desc":"正文里有 } 花括号"}}},"after":}</script>`;
    const note = parseNoteState(html);
    expect(note?.title).toBe('标题');
    expect(note?.desc).toBe('正文里有 } 花括号');
  });

  it('图片优先取 H5_DTL，缺失时退回 url，且最多 15 张', () => {
    const imageList = Array.from({ length: 20 }, (_, index) => ({
      url: `http://cdn.example.com/fallback-${index}.jpg`,
      infoList: [{ imageScene: 'H5_DTL', url: `http://cdn.example.com/dtl-${index}.jpg` }],
    }));
    const state = JSON.stringify({
      noteData: { data: { noteData: { title: 't', desc: 'd', imageList } } },
    });
    const html = `<script>window.__INITIAL_STATE__=${state}</script>`;

    const note = parseNoteState(html);
    expect(note?.images).toHaveLength(15);
    expect(note?.images[0]).toBe('https://cdn.example.com/dtl-0.jpg');
  });
});

describe('cleanNoteText', () => {
  it('去掉零宽字符，保留 emoji 与话题标记', () => {
    expect(cleanNoteText('西\u200b湖\ufeff一日游\u200d🚇#西湖#')).toBe('西湖一日游🚇#西湖#');
  });

  it('3 个以上连续换行折叠为 2 个，段落分隔保留', () => {
    expect(cleanNoteText('Day 1\n\n\n\n\n西湖\n\n灵隐寺')).toBe('Day 1\n\n西湖\n\n灵隐寺');
    // 只含空白的行也按空行处理
    expect(cleanNoteText('Day 1\n \t\n \t\n西湖')).toBe('Day 1\n\n西湖');
  });

  it('超过 20000 字符截断', () => {
    const cleaned = cleanNoteText('杭'.repeat(MAX_NOTE_TEXT_CHARS + 500));
    expect(cleaned).toHaveLength(MAX_NOTE_TEXT_CHARS);
  });

  it('首尾空白被 trim', () => {
    expect(cleanNoteText('\n\n  西湖  \n\n')).toBe('西湖');
  });
});

describe('GuideLinkService.resolve', () => {
  /** 构造一个带最终地址的响应，模拟跟随跳转后的 response.url */
  function stubResponse(url: string, status: number, body = ''): Response {
    const response = new Response(body, { status });
    Object.defineProperty(response, 'url', { value: url, configurable: true });
    return response;
  }

  function stubFetch(handler: (url: string) => Response | Promise<Response>): void {
    vi.stubGlobal('fetch', (input: string | URL | Request) =>
      Promise.resolve(handler(String(input))),
    );
  }

  function makeService(): GuideLinkService {
    return new GuideLinkService(new GuideLinkProvider());
  }

  interface HttpFailure {
    status: number;
    code: number;
    message: string;
    data: unknown;
  }

  async function resolveFailure(input: string): Promise<HttpFailure> {
    try {
      await makeService().resolve(input);
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      const body = error.getResponse();
      const record =
        typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
      return {
        status: error.getStatus(),
        code: typeof record.code === 'number' ? record.code : -1,
        message: typeof record.message === 'string' ? record.message : '',
        data: record.data,
      };
    }
    throw new Error('预期 resolve 抛错，但返回了结果');
  }

  it('整段分享文案 → 清洗后的正文与来源信息', async () => {
    stubFetch((url) => stubResponse(url, 200, FIXTURE_HTML));

    const result = await makeService().resolve(SHARE_TEXT);
    expect(result.source.type).toBe('link');
    expect(result.source.title).toBe(NOTE_TITLE);
    expect(result.source.author).toBe(NOTE_AUTHOR);
    expect(result.source.noteId).toBe(NOTE_ID);
    expect(result.source.images.length).toBeLessThanOrEqual(15);
    expect(result.source.images.every((url) => url.startsWith('https://'))).toBe(true);
    expect(result.text.length).toBeGreaterThan(100);
    expect(result.text).not.toContain('\u200b');
  });

  it('手机版 xhslink.cn 短链 → 同样走通整条链路', async () => {
    stubFetch((url) => stubResponse(url, 200, FIXTURE_HTML));

    const result = await makeService().resolve('https://xhslink.cn/o/9IIyc17Zrmc');
    expect(result.source.type).toBe('link');
    expect(result.source.title).toBe(NOTE_TITLE);
    expect(result.text.length).toBeGreaterThan(100);
  });

  it('小红书主页链接 → 400 + 10001（提示这不是笔记页）', async () => {
    const failure = await resolveFailure('https://www.xiaohongshu.com/user/profile/abc123');
    expect(failure.status).toBe(400);
    expect(failure.code).toBe(ErrorCode.ValidationFailed);
    expect(failure.message).toContain('不是笔记页');
  });

  it('抓取超时 → 422 + 12009', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('This operation was aborted', 'AbortError'));
          });
        }),
    );

    const pending = resolveFailure(NOTE_URL);
    await vi.advanceTimersByTimeAsync(LINK_FETCH_TIMEOUT_MS);
    const failure = await pending;

    expect(failure.status).toBe(422);
    expect(failure.code).toBe(ErrorCode.GuideLinkUnavailable);
    expect(failure.message).toContain('链接打开失败');
  });

  it('404 → 422 + 12009（笔记无法访问）', async () => {
    stubFetch((url) => stubResponse(url, 404));

    const failure = await resolveFailure(NOTE_URL);
    expect(failure.status).toBe(422);
    expect(failure.code).toBe(ErrorCode.GuideLinkUnavailable);
    expect(failure.message).toContain('无法访问');
  });

  it('200 但页面没有正文 → 422 + 12009', async () => {
    stubFetch((url) => stubResponse(url, 200, '<html><body>空页面</body></html>'));

    const failure = await resolveFailure(NOTE_URL);
    expect(failure.status).toBe(422);
    expect(failure.code).toBe(ErrorCode.GuideLinkUnavailable);
    expect(failure.message).toContain('没有可解析的文字内容');
  });

  it('页面带 300031（token 失效）→ 422 + 12009 且提示重新复制', async () => {
    stubFetch((url) => stubResponse(url, 200, '<html><body>{"error_code":300031}</body></html>'));

    const failure = await resolveFailure(NOTE_URL);
    expect(failure.status).toBe(422);
    expect(failure.code).toBe(ErrorCode.GuideLinkUnavailable);
    expect(failure.message).toContain('链接已失效');
  });

  it('响应体超过 2MB → 422 + 12009', async () => {
    stubFetch((url) => stubResponse(url, 200, 'a'.repeat(MAX_NOTE_HTML_BYTES + 1024)));

    const failure = await resolveFailure(NOTE_URL);
    expect(failure.status).toBe(422);
    expect(failure.code).toBe(ErrorCode.GuideLinkUnavailable);
  });

  it('跳转后离开白名单 → 400 + 10001', async () => {
    stubFetch(() => stubResponse('https://evil.example.com/x', 200, FIXTURE_HTML));

    const failure = await resolveFailure(NOTE_URL);
    expect(failure.status).toBe(400);
    expect(failure.code).toBe(ErrorCode.ValidationFailed);
    expect(failure.message).toContain('链接无效');
  });

  it('非小红书域名 → 400 + 10001，原因挂在 link 字段', async () => {
    const failure = await resolveFailure('https://example.com/x');

    expect(failure.status).toBe(400);
    expect(failure.code).toBe(ErrorCode.ValidationFailed);
    const data = failure.data as { errors?: Array<{ field: string; reason: string }> };
    expect(data.errors?.[0]?.field).toBe('link');
    expect(data.errors?.[0]?.reason).toBeTruthy();
  });

  it('没有链接 → 400 + 10001', async () => {
    const failure = await resolveFailure('今天天气不错，想去西湖逛逛');

    expect(failure.status).toBe(400);
    expect(failure.code).toBe(ErrorCode.ValidationFailed);
    expect(failure.message).toContain('请粘贴小红书分享链接');
  });
});
