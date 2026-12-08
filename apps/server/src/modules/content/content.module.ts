import { Module } from '@nestjs/common';
import { TravelModule } from '../travel/travel.module';
import { BrowseController } from './browse.controller';
import { BrowseRepository } from './browse.repository';
import { BrowseService } from './browse.service';
import { AdminContentController } from './admin-content.controller';
import { AdminTaskController } from './admin-task.controller';
import { AdminTagController } from './admin-tag.controller';
import { AdminTagService } from './admin-tag.service';
import { AdminContentExtrasService } from './admin-content-extras.service';
import { AdminLinkController, AdminTipController } from './admin-content-extras.controller';
import { AdminContentRepository } from './admin-content.repository';
import { AdminContentService } from './admin-content.service';
import { AdminImportService } from './admin-import.service';
import { CoordinateService } from './coordinate.service';
import { EnrichService } from './enrich.service';
import { IntroRepository } from './intro.repository';
import { IntroService } from './intro.service';
import { ContentRepository } from './content.repository';
import { ContentService } from './content.service';

/**
 * D4 内容供给域：M14 内容库与校准、M15 标签与理由、M16 贴士素材、M17 外链。
 * 内容读取统一经 ContentService 出口，C 端不直接读表。
 */
@Module({
  imports: [TravelModule],
  controllers: [BrowseController, AdminContentController, AdminTaskController, AdminTipController, AdminLinkController, AdminTagController],
  providers: [ContentRepository, ContentService, BrowseRepository, BrowseService, AdminContentRepository, AdminContentService, AdminContentExtrasService, AdminTagService, AdminImportService, CoordinateService, EnrichService, IntroRepository, IntroService],
  exports: [ContentService],
})
export class ContentModule {}