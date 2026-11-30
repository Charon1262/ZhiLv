import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Res,
  Body,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode } from '@zhilv/contracts';
import { uploadAvatarSchema } from '@zhilv/contracts';
import type { AvatarUploadResult } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../../shared/auth/auth.module';
import { parseOrThrow } from '../../../shared/common/validate';
import { S3Service } from '../../../shared/storage/s3.module';
import { ProfileService } from './profile.service';
import { AvatarService } from './avatar.service';

/** 图片大小上限（解码后字节数） */
const MAX_BYTES = 2 * 1024 * 1024;
/** 只允许这几个 MIME，避免把任意文件当图片存进去 */
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

@Controller('v1')
export class AvatarController {
  constructor(
    private readonly s3: S3Service,
    private readonly profile: ProfileService,
    private readonly avatars: AvatarService,
  ) {}

  /**
   * 上传头像：接收 dataUrl，落对象存储，写回用户资料。
   * 返回的地址是服务端中转路径（稳定，不会像签名地址那样过期）。
   */
  @Post('me/avatar')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async upload(
    @CurrentUser() user: { id: number },
    @Body() body: unknown,
  ): Promise<AvatarUploadResult> {
    const input = parseOrThrow(uploadAvatarSchema, body);
    const matched = input.dataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/s);
    if (!matched) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed, message: '图片格式不正确' });
    }

    const contentType = matched[1];
    if (!ALLOWED.has(contentType)) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: '只支持 JPEG / PNG / WebP',
      });
    }

    const buffer = Buffer.from(matched[2], 'base64');
    if (buffer.length > MAX_BYTES) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: `图片不能超过 ${MAX_BYTES / 1024 / 1024} MB`,
      });
    }

    // 先记下旧头像：写库成功后再删，避免中途失败把用户头像弄丢
    const before = await this.profile.getProfile(user.id);

    const key = `avatars/${user.id}/${Date.now()}.${EXT[contentType]}`;
    await this.s3.put(key, buffer, contentType);

    const avatarUrl = `/api/v1/avatars/${user.id}/${key.split('/').pop() as string}`;
    await this.profile.updateProfile(user.id, { avatarUrl });
    await this.avatars.removeIfReplaced(before.avatarUrl, avatarUrl);
    return { avatarUrl };
  }

  /** 头像读取：公开可访问，便于 <img> 直接引用（不加鉴权，路径含用户 id 不易枚举） */
  @Get('avatars/:userId/:file')
  async read(
    @Param('userId') userId: string,
    @Param('file') file: string,
    @Res() response: Response,
  ): Promise<void> {
    // 防目录穿越：只接受纯数字 id 与固定格式文件名
    if (!/^\d+$/.test(userId) || !/^[\w.-]+$/.test(file) || file.includes('..')) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '图片不存在' });
    }

    const object = await this.s3.get(`avatars/${userId}/${file}`);
    if (!object) {
      throw new NotFoundException({ code: ErrorCode.NotFound, message: '图片不存在' });
    }

    response.setHeader('Content-Type', object.contentType);
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.send(object.body);
  }
}
