import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ErrorCode } from '@zhilv/contracts';
import type { ApiResponse } from '@zhilv/contracts';
import type { TracedRequest } from './trace.middleware';

/**
 * 统一成功响应包装：{ code: 0, message: 'ok', data, traceId }
 * 见 04.API接口设计.md §1.3。
 */
@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponse<T>> {
    const request = context.switchToHttp().getRequest<TracedRequest>();

    return next.handle().pipe(
      map((data) => ({
        code: ErrorCode.Ok,
        message: 'ok',
        data,
        traceId: request.traceId ?? '',
      })),
    );
  }
}
