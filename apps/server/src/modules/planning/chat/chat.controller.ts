import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import type { ChatConfirmResult, ChatSessionDetail, ChatTurnResult } from '@zhilv/contracts';
import { chatMessageSchema } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../../shared/auth/auth.module';
import { parseOrThrow } from '../../../shared/common/validate';
import { ChatService } from './chat.service';

@Controller('v1/chat/sessions')
@UseGuards(SessionGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** 新建对话：返回开场白与第一个问题 */
  @Post()
  @HttpCode(200)
  create(@CurrentUser() user: { id: number }): Promise<ChatSessionDetail> {
    return this.chat.create(user.id);
  }

  /** 发消息：返回解析结果、追问与是否可确认 */
  @Post(':id/messages')
  @HttpCode(200)
  send(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) sessionId: number,
    @Body() body: unknown,
  ): Promise<ChatTurnResult> {
    const input = parseOrThrow(chatMessageSchema, body);
    return this.chat.sendMessage(user.id, sessionId, input.text);
  }

  /** 确认条件：确认后才允许生成（BR-15） */
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) sessionId: number,
  ): Promise<ChatConfirmResult> {
    return this.chat.confirm(user.id, sessionId);
  }

  /** 回看会话 */
  @Get(':id')
  get(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) sessionId: number,
  ): Promise<ChatSessionDetail> {
    return this.chat.get(user.id, sessionId);
  }
}
