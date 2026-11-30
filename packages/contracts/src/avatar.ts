/**
 * 头像上传（PATCH /v1/me 的 avatarUrl 由服务端生成，前端不直接拼地址）。
 * 用 dataUrl 而不是 multipart：避免为一张头像引入 multer 依赖，
 * 前端已在 canvas 里压到 512px，单张 100KB 上下，JSON 传输足够。
 */

import { z } from 'zod';

export const uploadAvatarSchema = z.object({
  /** data:image/(jpeg|png|webp);base64,xxx */
  dataUrl: z
    .string()
    .trim()
    .max(3_000_000, '图片过大，请重新选择')
    .regex(/^data:image\/(jpeg|png|webp);base64,/, '只支持 JPEG / PNG / WebP'),
});

export type UploadAvatarInput = z.infer<typeof uploadAvatarSchema>;

export interface AvatarUploadResult {
  avatarUrl: string;
}