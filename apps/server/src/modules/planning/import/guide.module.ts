import { Module } from '@nestjs/common';
import { ContentModule } from '../../content/content.module';
import { GuideController } from './guide.controller';
import { GuideExtractService } from './guide-extract.service';
import { GuideLinkProvider } from './guide-link.provider';
import { GuideLinkService } from './guide-link.service';
import { GuideService } from './guide.service';
import { GuideVerifyService } from './guide-verify.service';

/**
 * M06 攻略导入：语义抽取（DeepSeek）+ 高德核验 + 确认入库，
 * 外加「小红书链接 → 正文」的抓取链路（设计 07）。
 * 高德、埋点、Redis 都是全局模块，无需在此 imports。
 */
@Module({
  imports: [ContentModule],
  controllers: [GuideController],
  providers: [
    GuideService,
    GuideExtractService,
    GuideVerifyService,
    GuideLinkService,
    GuideLinkProvider,
  ],
  exports: [GuideService],
})
export class GuideModule {}
