/**
 * 账号与身份（M01）的接口契约。
 * 服务端用它做入参校验，前端用它推导请求类型，避免两边各写一套规则。
 */

import { z } from 'zod';

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^1[3-9]\d{9}$/, '手机号格式不正确');

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, '验证码为 6 位数字');

export const requestCodeSchema = z.object({
  phone: phoneSchema,
});

export const loginSchema = z.object({
  phone: phoneSchema,
  code: codeSchema,
  agreementVersion: z.string().min(1, '缺少协议版本'),
});

export const acceptAgreementSchema = z.object({
  version: z.string().min(1),
});

export type RequestCodeInput = z.infer<typeof requestCodeSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type AcceptAgreementInput = z.infer<typeof acceptAgreementSchema>;

export interface SessionUser {
  id: number;
  nickname: string;
  phoneMasked: string;
  status: 'active' | 'disabled' | 'deactivated';
  avatarUrl: string | null;
}

export interface PendingDeactivation {
  requestedAt: string;
  dueAt: string;
}

export interface LoginResult {
  token: string;
  expiresIn: number;
  user: SessionUser;
  isNewUser: boolean;
  pendingDeactivation: PendingDeactivation | null;
}

export interface SessionInfo {
  user: SessionUser;
  expiresAt: string;
}

export interface RequestCodeResult {
  sent: boolean;
  /** 仅开发环境返回固定测试码，生产环境必须为 undefined */
  debugCode?: string;
}

export interface AgreementInfo {
  version: string;
  effectiveAt: string;
  summary: string;
}
