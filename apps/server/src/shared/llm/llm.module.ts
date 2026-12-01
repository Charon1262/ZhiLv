import { Global, Module } from '@nestjs/common';
import { DeepseekClient } from './deepseek.client';

/**
 * 模型能力出口。
 * 对话/攻略解析与提案都要用，做成全局模块避免每个业务模块重复注册、也避免出现多个客户端实例。
 * 未配置 DEEPSEEK_API_KEY 时客户端自身会明确报错，不影响其它模块启动。
 */
@Global()
@Module({
  providers: [DeepseekClient],
  exports: [DeepseekClient],
})
export class LlmModule {}
