import { Module } from '@nestjs/common';
import { TravelModule } from '../travel/travel.module';
import { BrowseController } from './browse.controller';
import { BrowseRepository } from './browse.repository';
import { BrowseService } from './browse.service';
import { ContentRepository } from './content.repository';
import { ContentService } from './content.service';

/**
 * D4 内容供给域：M14 内容库与校准、M15 标签与理由、M16 贴士素材、M17 外链。
 * 内容读取统一经 ContentService 出口，C 端不直接读表。
 */
@Module({
  imports: [TravelModule],
  controllers: [BrowseController],
  providers: [ContentRepository, ContentService, BrowseRepository, BrowseService],
  exports: [ContentService],
})
export class ContentModule {}