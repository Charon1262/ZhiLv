import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '@zhilv/contracts';
import {
  INTRO_MAX_CHARS,
  INTRO_MIN_CHARS,
  buildIntroMessages,
  validateIntro,
} from '../src/modules/content/intro.prompt';
import { IntroService } from '../src/modules/content/intro.service';
import type { IntroRepository, IntroReviewTarget } from '../src/modules/content/intro.repository';
import type { AuditService } from '../src/shared/audit/audit.module';
import type { DeepseekClient } from '../src/shared/llm/deepseek.client';
import type { QueueService, TaskService } from '../src/shared/queue/queue.module';

/** 构造指定长度的合规中文文本：不含任何禁用词，便于单独验证长度规则 */
function chineseText(length: number): string {
  const unit = '西湖湖岸散布着历代园林与寺塔景致宜人';
  return unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
}

describe('validateIntro', () => {
  it('120 字正常文本通过', () => {
    const text = chineseText(120);
    const result = validateIntro(text);
    expect(result).toEqual({ ok: true, text });
  });

  it('60 与 240 字边界均通过', () => {
    expect(validateIntro(chineseText(INTRO_MIN_CHARS)).ok).toBe(true);
    expect(validateIntro(chineseText(INTRO_MAX_CHARS)).ok).toBe(true);
  });

  it('少于 60 字判 too_short', () => {
    expect(validateIntro(chineseText(INTRO_MIN_CHARS - 1))).toEqual({
      ok: false,
      reason: 'too_short',
    });
    expect(validateIntro('   ')).toEqual({ ok: false, reason: 'too_short' });
  });

  it('换行被压成空格，不因换行影响判断', () => {
    const text = `${chineseText(80)}\n\n\n${chineseText(40)}`;
    const result = validateIntro(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).not.toContain('\n');
  });

  it('含「网红」判 marketing_words', () => {
    expect(validateIntro(`${chineseText(120)}网红`)).toEqual({
      ok: false,
      reason: 'marketing_words',
    });
  });

  it('含「攻略」判 forbidden_words', () => {
    expect(validateIntro(`${chineseText(120)}攻略`)).toEqual({
      ok: false,
      reason: 'forbidden_words',
    });
  });

  it('含「门票 80 元」判 fabricated_price', () => {
    expect(validateIntro(`${chineseText(100)}门票 80 元`)).toEqual({
      ok: false,
      reason: 'fabricated_price',
    });
  });

  it('超长文本截断到 240 字以内，并优先在句读处收尾', () => {
    const result = validateIntro(`${chineseText(200)}。${chineseText(60)}`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text.length).toBeLessThanOrEqual(INTRO_MAX_CHARS);
    expect(result.text.endsWith('。')).toBe(true);
  });

  it('无句读的超长文本也能截断到 240 字', () => {
    const result = validateIntro(chineseText(300));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text.length).toBeLessThanOrEqual(INTRO_MAX_CHARS);
  });
});

describe('buildIntroMessages', () => {
  it('缺失字段输出「未知」，标签输出「无」', () => {
    const messages = buildIntroMessages({
      name: '西湖',
      city: '杭州市',
      poiType: 'sight',
      address: null,
      openHours: null,
      avgCost: null,
      suggestedMinutes: null,
      tags: [],
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    const user = messages[1]?.content ?? '';
    expect(user).toContain('景点名称：西湖');
    expect(user).toContain('所在城市：杭州市');
    expect(user).toContain('地址：未知');
    expect(user).toContain('标签：无');
  });
});

interface ReviewCalls {
  approved: Array<{ poiId: number; text: string; adminId: number; manualEdited: boolean }>;
  rejected: Array<{ poiId: number; adminId: number }>;
  audited: Array<Record<string, unknown>>;
}

/** 审核分支不依赖 DB / Redis / 网络，用最小假对象替换依赖 */
function makeReviewService(targetState: IntroReviewTarget | null): {
  service: IntroService;
  calls: ReviewCalls;
} {
  const calls: ReviewCalls = { approved: [], rejected: [], audited: [] };

  const repo = {
    findReviewTarget: async () => targetState,
    approve: async (poiId: number, text: string, adminId: number, manualEdited: boolean) => {
      calls.approved.push({ poiId, text, adminId, manualEdited });
    },
    reject: async (poiId: number, adminId: number) => {
      calls.rejected.push({ poiId, adminId });
    },
  } as unknown as IntroRepository;

  const audit = {
    record: async (input: Record<string, unknown>) => {
      calls.audited.push(input);
    },
  } as unknown as AuditService;

  // 审核路径不触碰 AI 与队列，构造时给空桩即可
  const deepseek = { configured: false } as unknown as DeepseekClient;
  const tasks = {} as unknown as TaskService;
  const queue = {} as unknown as QueueService;

  return {
    service: new IntroService(repo, deepseek, tasks, queue, audit),
    calls,
  };
}

function reviewTarget(overrides: Partial<IntroReviewTarget> = {}): IntroReviewTarget {
  return {
    id: 12,
    name: '西湖',
    status: 'visible',
    intro: null,
    introDraft: chineseText(120),
    introStatus: 'pending',
    ...overrides,
  };
}

async function captureError(promise: Promise<unknown>): Promise<HttpException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error('预期抛出异常，但调用成功了');
}

describe('IntroService.review', () => {
  it('expectedStatus 与实际状态不符抛 14003', async () => {
    const { service, calls } = makeReviewService(reviewTarget({ introStatus: 'rejected' }));
    const error = await captureError(
      service.review(12, { action: 'approve', expectedStatus: 'pending' }, 7),
    );
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: ErrorCode.IntroReviewConflict });
    expect(calls.approved).toHaveLength(0);
  });

  it('点位不存在或已下架返回 14001', async () => {
    const offline = makeReviewService(reviewTarget({ status: 'offline' }));
    const offlineError = await captureError(
      offline.service.review(12, { action: 'approve', expectedStatus: 'pending' }, 7),
    );
    expect(offlineError.getStatus()).toBe(404);
    expect(offlineError.getResponse()).toMatchObject({ code: ErrorCode.ContentOffline });

    const missing = makeReviewService(null);
    const missingError = await captureError(
      missing.service.review(12, { action: 'approve', expectedStatus: 'pending' }, 7),
    );
    expect(missingError.getStatus()).toBe(404);
  });

  it('approve 不传 text 时用草稿，且不算人工改写', async () => {
    const draft = chineseText(120);
    const { service, calls } = makeReviewService(reviewTarget({ introDraft: draft }));

    const result = await service.review(12, { action: 'approve', expectedStatus: 'pending' }, 7);

    expect(result).toEqual({ poiId: 12, introStatus: 'none', intro: draft });
    expect(calls.approved).toEqual([{ poiId: 12, text: draft, adminId: 7, manualEdited: false }]);
    expect(calls.rejected).toHaveLength(0);
    expect(calls.audited).toHaveLength(1);
  });

  it('approve 带 text 时以改写文本上线，并标记 manualEdited', async () => {
    const edited = chineseText(150);
    const { service, calls } = makeReviewService(reviewTarget());

    const result = await service.review(
      12,
      { action: 'approve', text: edited, expectedStatus: 'pending' },
      9,
    );

    expect(result).toEqual({ poiId: 12, introStatus: 'none', intro: edited });
    expect(calls.approved[0]?.manualEdited).toBe(true);
    expect(calls.approved[0]?.text).toBe(edited);
    // 审计只记动作与长度，不落正文
    expect(JSON.stringify(calls.audited)).not.toContain(edited);
  });

  it('approve 时既无 text 又无草稿抛 14003', async () => {
    const { service, calls } = makeReviewService(reviewTarget({ introDraft: null, introStatus: 'none' }));
    const error = await captureError(
      service.review(12, { action: 'approve', expectedStatus: 'none' }, 7),
    );
    expect(error.getResponse()).toMatchObject({ code: ErrorCode.IntroReviewConflict });
    expect(calls.approved).toHaveLength(0);
  });

  it('reject 只对待审草稿有效，非 pending 抛 14003', async () => {
    const { service, calls } = makeReviewService(
      reviewTarget({ introStatus: 'none', introDraft: null }),
    );
    const error = await captureError(
      service.review(12, { action: 'reject', expectedStatus: 'none' }, 7),
    );
    expect(error.getResponse()).toMatchObject({ code: ErrorCode.IntroReviewConflict });
    expect(calls.rejected).toHaveLength(0);
  });

  it('reject 成功后保留草稿，线上 intro 不变', async () => {
    const draft = chineseText(120);
    const online = chineseText(130);
    const { service, calls } = makeReviewService(
      reviewTarget({ introDraft: draft, intro: online }),
    );

    const result = await service.review(12, { action: 'reject', expectedStatus: 'pending' }, 7);

    expect(result).toEqual({ poiId: 12, introStatus: 'rejected', intro: online });
    expect(calls.rejected).toEqual([{ poiId: 12, adminId: 7 }]);
    expect(calls.approved).toHaveLength(0);
  });
});
