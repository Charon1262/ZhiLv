import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  preferencesSchema,
  rebindPhoneSchema,
  updateProfileSchema,
  type DeactivationInfo,
  type Preferences,
  type Profile,
  type RebindPhoneResult,
} from '@zhilv/contracts';
import { ProfileService } from './profile.service';
import { parseOrThrow } from '../../../shared/common/validate';
import {
  AllowDeactivated,
  CurrentUser,
  extractToken,
  SessionGuard,
} from '../../../shared/auth/auth.module';
import type { TracedRequest } from '../../../shared/common/trace.middleware';
import { ErrorCode } from '@zhilv/contracts';

@Controller('v1/me')
@UseGuards(SessionGuard)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  /** 我的资料 */
  @Get()
  get(@CurrentUser() user: { id: number }): Promise<Profile> {
    return this.profile.getProfile(user.id);
  }

  /** 修改昵称 / 头像 */
  @Patch()
  update(@CurrentUser() user: { id: number }, @Body() body: unknown): Promise<Profile> {
    const input = parseOrThrow(updateProfileSchema, body);
    return this.profile.updateProfile(user.id, input);
  }

  /** 换绑手机号（需新手机号 + 验证码） */
  @Post('phone/rebind')
  @HttpCode(200)
  rebind(
    @CurrentUser() user: { id: number },
    @Body() body: unknown,
  ): Promise<RebindPhoneResult> {
    const input = parseOrThrow(rebindPhoneSchema, body);
    return this.profile.rebindPhone(user.id, input.phone, input.code);
  }

  /** 偏好预设 */
  @Get('preferences')
  getPreferences(@CurrentUser() user: { id: number }): Promise<Preferences> {
    return this.profile.getPreferences(user.id);
  }

  /** 保存偏好预设（整份替换） */
  @Put('preferences')
  savePreferences(@CurrentUser() user: { id: number }, @Body() body: unknown): Promise<Preferences> {
    const input = parseOrThrow(preferencesSchema, body);
    return this.profile.savePreferences(user.id, input);
  }

  /** 申请注销：进入 7 天冷静期（Q10） */
  @Post('deactivate')
  @HttpCode(200)
  async deactivate(
    @CurrentUser() user: { id: number },
    @Req() req: TracedRequest,
  ): Promise<DeactivationInfo> {
    const token = extractToken(req.headers.authorization);
    if (!token) {
      throw new BadRequestException({ code: ErrorCode.Unauthorized, message: '登录已失效' });
    }
    return this.profile.deactivate(user.id, token);
  }

  /** 撤销注销：冷静期内唯一可用的接口 */
  @Post('deactivate/cancel')
  @HttpCode(200)
  @AllowDeactivated()
  cancelDeactivate(
    @CurrentUser() user: { id: number },
    @Req() req: TracedRequest,
  ): Promise<Profile> {
    const token = extractToken(req.headers.authorization);
    return this.profile.cancelDeactivate(user.id, token as string);
  }
}
