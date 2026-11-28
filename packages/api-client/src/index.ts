/**
 * 统一 API 客户端。
 * 负责：baseURL、token 注入、统一响应解包、错误码转异常。
 * 业务模块只依赖这里的 request/get/post，不直接碰 fetch。
 */

import { ErrorCode, ErrorMessage } from '@zhilv/contracts';
import type { ApiResponse } from '@zhilv/contracts';

export interface ApiClientOptions {
  /** 默认 /api，配合 Vite 代理指向后端 */
  baseUrl?: string;
  /** 返回当前登录 token；未登录返回空 */
  getToken?: () => string | null | undefined;
  /** 收到 10002 时回调（清除本地登录态、跳登录页） */
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

export class ApiError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly traceId?: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? '/api').replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  async function request<T>(
    method: Method,
    path: string,
    body?: unknown,
    init?: { headers?: Record<string, string>; signal?: AbortSignal },
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', ...init?.headers };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const token = options.getToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await doFetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: init?.signal,
    });

    let payload: ApiResponse<T> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      payload = null;
    }

    if (!payload) {
      throw new ApiError(
        response.status === 401 ? ErrorCode.Unauthorized : ErrorCode.InternalError,
        `服务响应异常（HTTP ${response.status}）`,
      );
    }

    if (payload.code !== ErrorCode.Ok) {
      if (payload.code === ErrorCode.Unauthorized) options.onUnauthorized?.();
      throw new ApiError(
        payload.code,
        payload.message || ErrorMessage[payload.code] || '请求失败',
        payload.traceId,
        payload.data,
      );
    }

    return payload.data;
  }

  return {
    baseUrl,
    request,
    get: <T>(path: string) => request<T>('GET', path),
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
    patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
    put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
    del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
