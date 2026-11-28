import { Module } from '@nestjs/common';
import { ContentModule } from '../../content/content.module';
import { GuideController } from './guide.controller';
import { GuideService } from './guide.service';

/** M06 攻略导入：规则版解析，后续可替换为模型解析 */
@Module({
  imports: [ContentModule],
  controllers: [GuideController],
  providers: [GuideService],
  exports: [GuideService],
})
export class GuideModule {}