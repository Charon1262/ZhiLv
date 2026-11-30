/**
 * 后台治理（M18）契约：登录、身份、权限点。
 * 后台会话与 C 端会话分开，互不串用。
 */

import { z } from 'zod';

export const adminLoginSchema = z.object({
  username: z.string().trim().min(3, '账号至少 3 位').max(32),
  password: z.string().min(8, '密码至少 8 位').max(64),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export interface AdminIdentity {
  id: number;
  username: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

export interface AdminLoginResult {
  token: string;
  expiresIn: number;
  admin: AdminIdentity;
}

/** 后台概览（同时用于验证权限守卫是否生效） */
export interface AdminOverview {
  users: number;
  trips: number;
  pois: number;
  openIssues: number;
}
