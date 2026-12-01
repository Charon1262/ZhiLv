/**
 * 小红书笔记页 SSR 状态解析（设计 07 §5.3 / §5.4）。
 * 纯函数、无 I/O：页面由 `guide-link.provider` 取回，这里只负责「HTML → 标题/正文/作者/图片」，
 * 因此可以直接用脱敏 fixture 做单测，不依赖外网与数据库。
 */

/** 移动端 UA 是打开公开笔记页的唯一开关（§4 变体 D/E）：桌面 UA 一律被登录墙拦下 */
export const MOBILE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

/** 单篇笔记最多回传的缩略图数量（§5.4），超出直接丢弃，不报错 */
export const MAX_NOTE_IMAGE_COUNT = 15;
/** 正文上限，与契约 `text` 上限保持一致（§5.4） */
export const MAX_NOTE_TEXT_CHARS = 20_000;
/** 抓取超时（§5.2）：实测约 0.5s，留 15 倍余量 */
export const LINK_FETCH_TIMEOUT_MS = 8_000;
/** 响应体上限 2MB（§5.2）：实测约 130KB，防大响应打爆内存 */
export const MAX_NOTE_HTML_BYTES = 2 * 1024 * 1024;

/** 解析出的笔记内容；图片是短期签名 URL，只当次展示，不落库、不打日志 */
export interface ParsedNote {
  title: string;
  desc: string;
  author: string | null;
  noteId: string | null;
  images: string[];
}

/** 页面没有可用正文时的场景分类，只用于服务端日志与对外文案映射（§5.5） */
export type MissingNoteReason = 'token_unusable' | 'note_unavailable' | 'empty_content';

const STATE_MARKER = '__INITIAL_STATE__=';
const NOTE_DATA_KEY = '"noteData"';
/** 页面里的 state 不是严格 JSON：含 `undefined` 字面量，先换成 `null` 再交给 JSON.parse */
const UNDEFINED_LITERAL = /:undefined(?=[,}])/g;
/** token 失效页的标记（§4 变体 F：页面内 error_code=300031） */
const TOKEN_UNUSABLE_MARKER = /error_?code["']?\s*[:=]\s*["']?300031/i;

/**
 * 从笔记页 HTML 里取标题、正文、作者、图片。
 * 成功判定是硬条件：`title` 与 `desc` 都非空——HTTP 200 也可能是一个空页（§4 变体 G）。
 */
export function parseNoteState(html: string): ParsedNote | null {
  const state = readInitialState(html);
  if (!state) return null;

  const note = readNoteNode(state);
  if (!note) return null;

  const title = readText(note.title);
  const desc = readText(note.desc);
  if (!title || !desc) return null;

  const user = readRecord(note.user);
  return {
    title,
    desc,
    author: user ? readText(user.nickName) : null,
    noteId: readText(note.noteId),
    images: readImages(note.imageList),
  };
}

/**
 * 页面解析不出正文时，按 §5.5 区分三种用户可感知的失败：
 * token 缺失/失效（300031）、笔记不可访问（state 在但 data 为空）、页面本身没有正文。
 */
export function classifyMissingNote(html: string): MissingNoteReason {
  if (TOKEN_UNUSABLE_MARKER.test(html)) return 'token_unusable';

  const state = readInitialState(html);
  const noteData = state ? readRecord(state.noteData) : null;
  if (noteData) {
    const data = readRecord(noteData.data);
    // noteData 存在但 data 为空，就是「笔记不存在/已删除/无权限」的空壳页
    if (!data || Object.keys(data).length === 0) return 'note_unavailable';
  }
  return 'empty_content';
}

/**
 * 正文清洗（§5.4）：去零宽字符、折叠大片空行、截断到 20000 字符。
 * 保留 emoji 与 `#话题#`——抽取器要靠「Day1」「#西湖#」这类线索判断天数和城市。
 */
export function cleanNoteText(desc: string): string {
  // 零宽字符会把同一个地名拆成两个 token，导致抽取与 evidence 定位都失效
  const withoutZeroWidth = desc.replace(/[\u200b-\u200d\ufeff]/g, '');
  // 连续 3 个以上换行（含只含空白的行）折叠成 2 个换行：保留段落分隔，去掉大片空洞
  const folded = withoutZeroWidth.replace(/(?:\r?\n[ \t]*){3,}/g, '\n\n');
  const trimmed = folded.trim();
  return trimmed.length > MAX_NOTE_TEXT_CHARS ? trimmed.slice(0, MAX_NOTE_TEXT_CHARS) : trimmed;
}

/** 定位 `__INITIAL_STATE__=` 到其后第一个 `</script>`，取中间文本并容错解析 */
function readInitialState(html: string): Record<string, unknown> | null {
  const marker = html.indexOf(STATE_MARKER);
  if (marker < 0) return null;

  const from = marker + STATE_MARKER.length;
  const end = html.indexOf('</script>', from);
  const raw = end < 0 ? html.slice(from) : html.slice(from, end);
  return parseStateJson(raw);
}

function parseStateJson(raw: string): Record<string, unknown> | null {
  const tolerant = raw.replace(UNDEFINED_LITERAL, ':null');
  const parsed = tryParseObject(tolerant);
  if (parsed) return parsed;

  // 兜底：整体仍不合法时，只把 noteData 那段按括号配平截出来单独 parse
  const noteData = sliceNoteData(tolerant);
  if (!noteData) return null;
  const value = tryParseObject(noteData);
  return value ? { noteData: value } : null;
}

function tryParseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return readRecord(value);
  } catch {
    return null;
  }
}

/**
 * 从 `"noteData":` 起做括号配平扫描。
 * 必须跳过字符串内部的 `{`/`}` 与转义，否则会被正文里的花括号提前截断。
 */
function sliceNoteData(text: string): string | null {
  const key = text.indexOf(NOTE_DATA_KEY);
  if (key < 0) return null;

  const start = text.indexOf('{', key + NOTE_DATA_KEY.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      depth += 1;
      continue;
    }
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

/** noteData.data.noteData 是唯一可信的正文节点，逐层取对象，任何一层不对都判失败 */
function readNoteNode(state: Record<string, unknown>): Record<string, unknown> | null {
  const noteData = readRecord(state.noteData);
  const data = noteData ? readRecord(noteData.data) : null;
  return data ? readRecord(data.noteData) : null;
}

function readImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const urls: string[] = [];
  for (const item of value) {
    const image = readRecord(item);
    if (!image) continue;

    const url = toHttpsUrl(pickImageUrl(image));
    if (!url || urls.includes(url)) continue;

    urls.push(url);
    if (urls.length >= MAX_NOTE_IMAGE_COUNT) break;
  }
  return urls;
}

/** 优先取 H5 详情图（H5_DTL），缺失时退回 imageList[].url */
function pickImageUrl(image: Record<string, unknown>): string | null {
  const infoList = Array.isArray(image.infoList) ? image.infoList : [];
  for (const info of infoList) {
    const record = readRecord(info);
    if (!record || record.imageScene !== 'H5_DTL') continue;
    const url = readText(record.url);
    if (url) return url;
  }
  return readText(image.url);
}

/** 图片统一转 HTTPS（§5.4）：页面给的直链是 http，前端混合内容会被浏览器拦掉 */
function toHttpsUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
  return trimmed.startsWith('https://') ? trimmed : null;
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
