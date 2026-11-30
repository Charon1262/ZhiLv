import { Injectable, Logger } from '@nestjs/common';
import { S3Service } from '../../../shared/storage/s3.module';

/**
 * 头像文件的回收。
 *
 * 头像走「上传新文件 + 改资料指向」，旧文件不会自动消失；
 * 不处理的话每次换头像都会在对象存储里留一个无人引用的文件。
 */
@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(private readonly s3: S3Service) {}

  /**
   * 把资料里的头像地址还原成对象存储的 key。
   * 地址形如 `/api/v1/avatars/4/1795885253634.jpg`，对应 key `avatars/4/1795885253634.jpg`。
   * 外部地址（http 开头）不归我们管，返回 null。
   */
  keyOf(avatarUrl: string | null | undefined): string | null {
    if (!avatarUrl) return null;
    const matched = avatarUrl.match(/^\/api\/v1\/avatars\/([\w.-]+\/[\w.-]+)$/);
    return matched ? `avatars/${matched[1]}` : null;
  }

  /** 删除某个头像文件；失败只记日志，不影响主流程 */
  async remove(avatarUrl: string | null | undefined): Promise<void> {
    const key = this.keyOf(avatarUrl);
    if (!key) return;
    try {
      await this.s3.remove(key);
      this.logger.log(`已清理旧头像 ${key}`);
    } catch (error) {
      this.logger.warn(`清理头像失败 ${key}: ${(error as Error).message}`);
    }
  }

  /** 换头像时调用：新旧不同则删旧的 */
  async removeIfReplaced(
    previousUrl: string | null | undefined,
    nextUrl: string | null | undefined,
  ): Promise<void> {
    if (!previousUrl || previousUrl === nextUrl) return;
    await this.remove(previousUrl);
  }
}
