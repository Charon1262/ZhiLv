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

/** 网关层的这些状态码通常意味着后端正在重启，不是业务错误 */
const RESTART_STATUS = new Set([500, 502, 503, 504]);

/** 后端不可达时给用户的提示，避免直接暴露 HTTP 状态码 */
const RESTART_MESSAGE = '服务正在重启，请稍候重试';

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

    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: init?.signal,
      });
    } catch (error) {
      // 网络层失败：后端没起、被 kill、端口换掉
      if ((error as Error).name === 'AbortError') throw error;
      throw new ApiError(ErrorCode.InternalError, RESTART_MESSAGE);
    }

    // 只在 GET 上重试：后端重启实测有 8–10 秒不可用，
    // 而 POST/PATCH 重放可能产生重复数据（重复生成行程、重复下单）。
    if (method === 'GET' && RESTART_STATUS.has(response.status)) {
      for (const delay of [1_500, 3_000]) {
        await sleep(delay);
        try {
          response = await doFetch(`${baseUrl}${path}`, { method, headers, signal: init?.signal });
          if (!RESTART_STATUS.has(response.status)) break;
        } catch {
          // 仍然连不上，继续下一次重试
        }
      }
    }

    let payload: ApiResponse<T> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      payload = null;
    }

    if (!payload) {
      throw new ApiError(
        response.status === 401 ? ErrorCode.Unauthorized : ErrorCode.InternalError,
        RESTART_STATUS.has(response.status) || response.status === 0
          ? RESTART_MESSAGE
          : `服务响应异常（HTTP ${response.status}）`,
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type ApiClient = ReturnType<typeof createApiClient>;
