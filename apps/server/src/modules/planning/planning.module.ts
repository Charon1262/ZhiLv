import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { ChatModule } from './chat/chat.module';
import { CollabModule } from './collab/collab.module';
import { GuideModule } from './import/guide.module';
import { PlanModule } from './plan.module';
import { TaskController } from './task.controller';
import { TripController } from './trip.controller';
import { BudgetAdvisorService } from './budget-advisor.service';
import { TripEditRepository } from './trip-edit.repository';
import { TripGeneratorService } from './trip-generator.service';
import { ChecklistService } from './checklist.service';
import { TripRepository } from './trip.repository';
import { TripService } from './trip.service';

/**
 * D2 规划域：M04 条件输入、M05 对话、M06 攻略导入、M07 生成、M08 行程编辑。
 * M09 AI 调整助手在应用层（proposal 模块）落地，反向依赖本模块。
 */
@Module({
  imports: [ContentModule, PlanModule, ChatModule, GuideModule, CollabModule],
  controllers: [TripController, TaskController],
  providers: [
    TripRepository,
    TripEditRepository,
    TripService,
    TripGeneratorService,
    ChecklistService,
    BudgetAdvisorService,
  ],
  // 导出仓储与预算建议是为了让外层（AI 提案、方案页）复用同一套读写与建议实现，避免重复 SQL
  exports: [
    TripService,
    TripGeneratorService,
    TripRepository,
    TripEditRepository,
    BudgetAdvisorService,
  ],
})
export class PlanningModule {}
