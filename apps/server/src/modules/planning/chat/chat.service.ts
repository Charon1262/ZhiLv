import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  ChatConfirmResult,
  ChatSessionDetail,
  ChatTurnResult,
  ConditionDraft,
  PendingField,
} from '@zhilv/contracts';
import { ChatRepository } from './chat.repository';
import { ChatAssistantService } from './chat-assistant.service';
import { ContentService } from '../../content/content.service';
import {
  computePending,
  draftToCondition,
  emptyDraft,
  CONDITION_PARSER,
  PENDING_ORDER,
  PENDING_QUESTION,
  type ConditionParser,
} from '../../../shared/nlp/condition-parser';

/**
 * M05 对话式规划。
 * 每轮只追问一个缺失项（FR-CHAT-03），解析结果不直接生成，必须确认（BR-15）。
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly repo: ChatRepository,
    private readonly content: ContentService,
    @Inject(CONDITION_PARSER) private readonly parser: ConditionParser,
    private readonly assistant: ChatAssistantService,
  ) {}

  async create(userId: number): Promise<ChatSessionDetail> {
    const cities = await this.cityNames();
    const greeting = `想去哪儿玩？可以直接说，比如「下周末带娃去上海玩三天，预算三千五」。目前开通：${cities.join('、')}`;
    const messages = [{ role: 'assistant' as const, text: greeting, at: new Date().toISOString() }];
    const sessionId = await this.repo.create(userId, messages, emptyDraft());

    return {
      sessionId,
      status: 'active',
      messages,
      parsed: emptyDraft(),
      canConfirm: false,
    };
  }

  async sendMessage(userId: number, sessionId: number, text: string): Promise<ChatTurnResult> {
    const session = await this.requireSession(sessionId, userId);
    if (session.status === 'confirmed') {
      throw new BadRequestException({ code: ErrorCode.Conflict, message: '该会话已确认，请新建会话' });
    }

    const cities = await this.cityNames();
    // 优先大模型理解；未配置或调用失败时自动回落规则版（assistant 内部处理）
    const understood = await this.assistant.respond({
      text,
      draft: session.parsed_condition,
      cities,
      history: session.messages.map((item) => ({ role: item.role, text: item.text })),
    });
    const merged = this.mergeDraft(session.parsed_condition, understood.patch);
    const pending = computePending(merged);

    const messages = [
      ...session.messages,
      { role: 'user' as const, text, at: new Date().toISOString() },
    ];
    const reply = understood.reply;
    messages.push({ role: 'assistant' as const, text: reply, at: new Date().toISOString() });

    const turn = messages.filter((item) => item.role === 'user').length;
    await this.repo.save(sessionId, messages, merged, turn);

    return {
      sessionId,
      reply,
      parsed: merged,
      pendingFields: pending,
      turn,
      canConfirm: pending.length === 0,
      inferred: understood.inferred,
      source: understood.source,
    };
  }

  async confirm(userId: number, sessionId: number): Promise<ChatConfirmResult> {
    const session = await this.requireSession(sessionId, userId);
    const pending = computePending(session.parsed_condition);
    if (pending.length > 0) {
      throw new BadRequestException({
        code: ErrorCode.InvalidCondition,
        message: `还差这些信息：${pending.map((item) => PENDING_QUESTION[item]).join('；')}`,
        data: { pendingFields: pending },
      });
    }

    await this.repo.updateStatus(sessionId, 'confirmed');
    this.logger.log(`对话条件已确认 sessionId=${sessionId}`);
    return { condition: draftToCondition(session.parsed_condition) };
  }

  async get(userId: number, sessionId: number): Promise<ChatSessionDetail> {
    const session = await this.requireSession(sessionId, userId);
    const pending = computePending(session.parsed_condition);
    return {
      sessionId: session.id,
      status: session.status,
      messages: session.messages,
      parsed: session.parsed_condition,
      canConfirm: pending.length === 0 && session.status === 'active',
    };
  }

  private buildReply(draft: ConditionDraft, pending: PendingField[], cities: string[]): string {
    if (pending.length > 0) {
      const next = PENDING_ORDER.find((field) => pending.includes(field))!;
      const base = PENDING_QUESTION[next];
      return next === 'destinations' ? `${base}${cities.join('、')}` : base;
    }
    return `条件齐了：${draft.destinations.join('、')} · ${draft.dayCount} 天 · ${draft.travelers?.adults ?? 2} 人 · 预算 ¥${draft.budgetAmount}。确认后开始生成方案。`;
  }

  private mergeDraft(current: ConditionDraft, patch: Partial<ConditionDraft>): ConditionDraft {
    return {
      destinations: patch.destinations?.length ? patch.destinations : current.destinations,
      startDate: patch.startDate ?? current.startDate,
      dayCount: patch.dayCount ?? current.dayCount,
      travelers: patch.travelers ?? current.travelers,
      budgetAmount: patch.budgetAmount ?? current.budgetAmount,
      prefs: { ...current.prefs, ...(patch.prefs ?? {}) },
    };
  }

  private async cityNames(): Promise<string[]> {
    const cities = await this.content.listSelectableDestinations();
    return cities.map((city) => city.name);
  }

  private async requireSession(sessionId: number, userId: number) {
    const session = await this.repo.findById(sessionId, userId);
    if (!session) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '会话不存在' });
    }
    return session;
  }
}
