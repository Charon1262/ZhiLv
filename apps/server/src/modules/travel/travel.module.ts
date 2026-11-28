import { Module } from '@nestjs/common';
import { TripRepository } from '../planning/trip.repository';
import { FavoriteRepository } from './favorite.repository';
import { FavoriteService } from './favorite.service';
import { TipRepository } from './tip.repository';
import { TipService } from './tip.service';
import { FavoriteController, TipController } from './travel.controller';

/**
 * D3 旅行服务域：M11 收藏、M12 场景贴士。
 * M13 导出在后续落地。
 */
@Module({
  controllers: [FavoriteController, TipController],
  providers: [FavoriteRepository, FavoriteService, TipRepository, TipService, TripRepository],
  exports: [FavoriteRepository, FavoriteService, TipService],
})
export class TravelModule {}