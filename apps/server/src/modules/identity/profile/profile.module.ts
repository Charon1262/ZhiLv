import { Module } from '@nestjs/common';
import { IdentityAuthModule } from '../auth/auth.module';
import { PlanningModule } from '../../planning/planning.module';
import { AvatarController } from './avatar.controller';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { ProfileRepository } from './profile.repository';
import { AvatarService } from './avatar.service';

/** M02 个人中心：资料、偏好预设、换绑手机号、注销冷静期 */
@Module({
  imports: [IdentityAuthModule, PlanningModule],
  controllers: [ProfileController, AvatarController],
  providers: [ProfileService, ProfileRepository, AvatarService],
  exports: [ProfileService],
})
export class IdentityProfileModule {}
