import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { PlanningModule } from '../planning/planning.module';
import { TravelModule } from '../travel/travel.module';
import { OptionalAuthModule } from '../../shared/auth/optional-session.guard';
import { HomeController } from './home.controller';
import { HomeService } from './home.service';

/** M03 首页聚合：只做编排，不持有数据 */
@Module({
  imports: [ContentModule, PlanningModule, TravelModule, OptionalAuthModule],
  controllers: [HomeController],
  providers: [HomeService],
})
export class HomeModule {}