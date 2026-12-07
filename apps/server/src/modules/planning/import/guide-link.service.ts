import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type { GuideImportSource } from '@zhilv/contracts';
import { classifyMissingNote, cleanNoteText, parseNoteState } from './guide-link.parser';
import {
  GuideLinkError,
  GuideLinkProvider,
  isAllowedHost,
  resolveShareLink,
  type GuideLinkFailureReason,
} from './guide-link.provider';

/**
 * 链接导入的编排（设计 07 §5.5 / §8.2）。
 * 职责边界：provider 负责外呼、parser 负责纯解析，本服务只做「串起来 + 把失败翻译成业务异常」。
 * 对外只暴露用户可读文案，内部 reason 仅供日志与埋点（避免暴露第三方细节）。
 */

/** 400 场景：输入本身不是可用的链接，原因挂在 link 字段上（§1.3 字段级错误） */
const INVALID_LINK_COPY: Record<
  'link_not_found' | 'unsupported_host' | 'not_a_note_link' | 'unsafe_redirect',
  { message: string; reason: string }
> = {
  link_not_found: { message: '请粘贴小红书分享链接或笔记正文', reason: '没有识别到小红书链接' },
  unsupported_host: {
    message: '目前只支持小红书链接，请改用粘贴正文导入',
    reason: '链接域名不受支持',
  },
  // 小红书主页/搜索页等：链接是小红书的，但不是一篇笔记
  not_a_note_link: {
    message: '这个链接不是笔记页，请打开具体笔记后点「分享 → 复制链接」',
    reason: '链接不是笔记页',
  },
  unsafe_redirect: {
    message: '链接无效，请重新在小红书复制分享链接',
    reason: '链接跳转到了非小红书页面',
  },
};

/** 422 场景：链接合法但笔记内容不可用，统一引导改用粘贴正文（§5.5） */
const UNAVAILABLE_LINK_COPY: Record<
  'unreachable' | 'note_unavailable' | 'token_unusable' | 'empty_content',
  string
> = {
  unreachable: '链接打开失败，请改用「粘贴正文」导入',
  // 裸链接（缺 xsec_token）与已删除笔记在小红书侧表现相同（都落到 404 页），
  // 分不清就不猜，文案同时给出「重新复制分享链接」与「粘贴正文」两条出路。
  note_unavailable:
    '这篇笔记无法访问（可能已删除、非公开，或分享链接不完整），请重新复制分享链接或改用「粘贴正文」',
  token_unusable: '链接已失效，请在小红书重新复制分享链接，或改用「粘贴正文」',
  empty_content: '这篇笔记没有可解析的文字内容，请改用「粘贴正文」',
};

/** 失败响应的形状：与全局过滤器约定的 `{ code, message, data }` 一致 */
type GuideLinkExceptionBody = {
  code: number;
  message: string;
  data?: { errors: Array<{ field: string; reason: string }> };
};

/**
 * 抓取失败的业务异常。
 * `reason` 留给上层写 `guide_link_failed` 埋点；响应体里只有用户可读文案，不含 reason 枚举。
 */
export class GuideLinkException extends HttpException {
  readonly reason: GuideLinkFailureReason;

  constructor(reason: GuideLinkFailureReason, status: number, body: GuideLinkExceptionBody) {
    super(body, status);
    this.reason = reason;
  }
}

@Injectable()
export class GuideLinkService {
  private readonly logger = new Logger(GuideLinkService.name);

  constructor(private readonly provider: GuideLinkProvider) {}

  /** 分享文案/链接 → 清洗后的正文 + 来源信息（标题、作者、noteId、缩略图） */
  async resolve(rawInput: string): Promise<{ text: string; source: GuideImportSource }> {
    // 分类交给 provider：没链接 / 非小红书 / 是小红书但不是笔记页，三种文案不同
    const resolution = resolveShareLink(rawInput);
    if (!('url' in resolution)) throw this.toException(resolution.reason);
    const url = resolution.url;

    const host = hostOf(url);
    if (!host || !isAllowedHost(host)) throw this.toException('unsupported_host');

    let html: string;
    try {
      const page = await this.provider.fetchNoteHtml(url);
      html = page.html;
    } catch (error) {
      throw this.fail(error);
    }

    const note = parseNoteState(html);
    if (!note) {
      throw this.fail(new GuideLinkError(classifyMissingNote(html), '页面没有可用正文'));
    }

    const text = cleanNoteText(note.desc);
    if (!text) throw this.fail(new GuideLinkError('empty_content', '正文清洗后为空'), note.noteId);

    this.logger.log(
      `链接解析完成 note=${shortNoteId(note.noteId)} 图片=${note.images.length} 字数=${text.length}`,
    );

    return {
      text,
      source: {
        type: 'link',
        title: note.title,
        author: note.author,
        noteId: note.noteId,
        images: note.images,
      },
    };
  }

  /** 失败日志只留分类与 noteId 前 8 位：不打印链接、xsec_token、正文（§5.2 / §8.4） */
  private fail(error: unknown, noteId: string | null = null): GuideLinkException {
    const failure =
      error instanceof GuideLinkError
        ? error
        : new GuideLinkError('unreachable', error instanceof Error ? error.message : '未知错误');

    this.logger.warn(
      `链接抓取失败 reason=${failure.reason}${noteId ? ` note=${shortNoteId(noteId)}` : ''}`,
    );
    return this.toException(failure.reason);
  }

  private toException(reason: GuideLinkFailureReason): GuideLinkException {
    if (isInvalidReason(reason)) {
      const copy = INVALID_LINK_COPY[reason];
      return new GuideLinkException(reason, HttpStatus.BAD_REQUEST, {
        code: ErrorCode.ValidationFailed,
        message: copy.message,
        data: { errors: [{ field: 'link', reason: copy.reason }] },
      });
    }

    return new GuideLinkException(reason, HttpStatus.UNPROCESSABLE_ENTITY, {
      code: ErrorCode.GuideLinkUnavailable,
      message: UNAVAILABLE_LINK_COPY[reason],
    });
  }
}

function isInvalidReason(reason: GuideLinkFailureReason): reason is keyof typeof INVALID_LINK_COPY {
  return reason in INVALID_LINK_COPY;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function shortNoteId(noteId: string | null): string {
  return noteId ? noteId.slice(0, 8) : 'unknown';
}
