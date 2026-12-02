import { Module } from '@nestjs/common';
import { ContentModule } from '../../content/content.module';
import { ChatController } from './chat.controller';
import { ChatRepository } from './chat.repository';
import { ChatService } from './chat.service';
import { ChatAssistantService } from './chat-assistant.service';
import { CONDITION_PARSER, RuleBasedConditionParser } from '../../../shared/nlp/condition-parser';

/**
 * M05 对话式规划。
 * 解析器通过 CONDITION_PARSER 注入：当前是规则版，
 * 接入大模型后换成 LlmConditionParser 即可，ChatService 不用改。
 */
@Module({
  imports: [ContentModule],
  controllers: [ChatController],
  providers: [
    ChatRepository,
    ChatService,
    ChatAssistantService,
    { provide: CONDITION_PARSER, useClass: RuleBasedConditionParser },
  ],
  exports: [ChatService],
})
export class ChatModule {}
