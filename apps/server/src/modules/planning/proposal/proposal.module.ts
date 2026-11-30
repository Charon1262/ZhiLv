import { Module } from '@nestjs/common';
import { DeepseekClient } from '../../../shared/llm/deepseek.client';
import { ContentModule } from '../../content/content.module';
import { PlanningModule } from '../planning.module';
import { ProposalController } from './proposal.controller';
import { ProposalRepository } from './proposal.repository';
import { ProposalService } from './proposal.service';

/**
 * M09 AI 调整提案。
 * 由应用层注册、反向依赖规划域（TripService 依赖规划域内的生成器），
 * 因此不能放进 PlanningModule，否则会形成循环。
 */
@Module({
  imports: [ContentModule, PlanningModule],
  controllers: [ProposalController],
  providers: [ProposalRepository, ProposalService, DeepseekClient],
  exports: [ProposalService],
})
export class ProposalModule {}