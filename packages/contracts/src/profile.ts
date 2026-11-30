/**
 * 个人中心（M02）契约：资料、偏好预设、换绑手机号、注销。
 */

import { z } from 'zod';
import { codeSchema, phoneSchema } from './auth';

export const updateProfileSchema = z
  .object({
    nickname: z.string().trim().min(1, '昵称不能为空').max(20, '昵称最多 20 个字').optional(),
    // 头像可能是对象存储的相对路径（由服务端 /api/v1/avatars/** 中转），因此同时接受绝对 URL
    avatarUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (value) => value.startsWith('/') || /^https?:\/\//.test(value),
        '头像地址必须是绝对 URL 或以 / 开头的路径',
      )
      .nullable()
      .optional(),
  })
  .refine((value) => value.nickname !== undefined || value.avatarUrl !== undefined, {
    message: '至少修改一项',
  });

export const rebindPhoneSchema = z.object({
  phone: phoneSchema,
  code: codeSchema,
});

const prefTagsSchema = z
  .object({
    crowd: z.array(z.string().max(20)).max(10).default([]),
    interest: z.array(z.string().max(20)).max(20).default([]),
    pace: z.array(z.string().max(20)).max(5).default([]),
    budget: z.array(z.string().max(20)).max(5).default([]),
  })
  .default({ crowd: [], interest: [], pace: [], budget: [] });

const travelerTemplateSchema = z
  .object({
    adults: z.number().int().min(1).max(20).default(2),
    children: z.number().int().min(0).max(20).default(0),
    elders: z.number().int().min(0).max(20).default(0),
    relation: z.string().max(20).optional(),
  })
  .default({ adults: 2, children: 0, elders: 0 });

export const preferencesSchema = z.object({
  prefTags: prefTagsSchema,
  travelerTemplate: travelerTemplateSchema,
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type RebindPhoneInput = z.infer<typeof rebindPhoneSchema>;
export type PreferencesInput = z.infer<typeof preferencesSchema>;
export type PrefTags = z.infer<typeof prefTagsSchema>;
export type TravelerTemplate = z.infer<typeof travelerTemplateSchema>;

export interface DeactivationInfo {
  requestedAt: string;
  dueAt: string;
}

export interface Profile {
  id: number;
  nickname: string;
  avatarUrl: string | null;
  phoneMasked: string;
  status: 'active' | 'disabled' | 'deactivated';
  agreementVersion: string | null;
  createdAt: string;
  /** 处于注销冷静期时非空（Q10：7 天内可撤销） */
  deactivation: DeactivationInfo | null;
}

export interface Preferences {
  prefTags: PrefTags;
  travelerTemplate: TravelerTemplate;
}

export interface RebindPhoneResult {
  phoneMasked: string;
}
