import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import type { PlanOptions } from '@zhilv/contracts';
import { ContentModule } from '../content/content.module';
import { ContentService } from '../content/content.service';
import { OptionalSessionGuard } from '../../shared/auth/optional-session.guard';

/** 规划上限：与 PRD 的「首期 3–5 城、单次最长 15 天」保持一致 */
const PLAN_LIMITS = {
  maxDays: 15,
  maxDestinations: 5,
  maxBudget: '100000.00',
  maxTravelers: 20,
};

@Controller('v1/plan')
@UseGuards(OptionalSessionGuard)
export class PlanController {
  constructor(private readonly content: ContentService) {}

  /** 表单可选项：城市、分域标签、上限约束 */
  @Get('options')
  async options(): Promise<PlanOptions> {
    const [destinations, tags] = await Promise.all([
      this.content.listSelectableDestinations(),
      this.content.listTagGroups(),
    ]);
    return { destinations, tags, limits: PLAN_LIMITS };
  }
}

@Module({
  imports: [ContentModule],
  controllers: [PlanController],
})
export class PlanModule {}
