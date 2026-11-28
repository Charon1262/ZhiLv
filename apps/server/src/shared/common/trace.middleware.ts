import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface TracedRequest extends Request {
  traceId: string;
  /** 由 SessionGuard 注入 */
  user?: { id: number; role: 'user' | 'admin' };
}

/**
 * 为每个请求生成 traceId，并回写到响应头。
 * 与 04.API接口设计.md §1.1「所有响应带 traceId」对应。
 */
export function traceIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-trace-id');
  const traceId = incoming && incoming.length <= 64 ? incoming : randomUUID();
  (req as TracedRequest).traceId = traceId;
  res.setHeader('x-trace-id', traceId);
  next();
}
