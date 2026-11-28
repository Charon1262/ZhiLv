import { Module } from '@nestjs/common';
import { IdentityAuthModule } from './auth/auth.module';
import { IdentityProfileModule } from './profile/profile.module';

/**
 * D1 用户与身份域：M01 账号与身份、M02 个人中心。
 */
@Module({
  imports: [IdentityAuthModule, IdentityProfileModule],
  exports: [IdentityProfileModule],
})
export class IdentityModule {}
