import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode, ErrorMessage } from '@zhilv/contracts';
import type { ApiResponse, FieldError } from '@zhilv/contracts';
import type { TracedRequest } from './trace.middleware';

/** HTTP 状态码 -> 业务码，保证两者不矛盾（规范 §5.5） */
const STATUS_TO_CODE: Record<number, number> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.ValidationFailed,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.Unauthorized,
  [HttpStatus.FORBIDDEN]: ErrorCode.Forbidden,
  [HttpStatus.NOT_FOUND]: ErrorCode.NotFound,
  [HttpStatus.CONFLICT]: ErrorCode.Conflict,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RateLimited,
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<TracedRequest>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: number = ErrorCode.InternalError;
    let message: string = ErrorMessage[ErrorCode.InternalError] ?? '服务异常';
    let detail: unknown = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = STATUS_TO_CODE[status] ?? ErrorCode.InternalError;

      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        // 允许业务层通过 throw new HttpException({ code, message, data }, status) 指定业务码
        if (typeof record.code === 'number') code = record.code;
        if (typeof record.message === 'string') message = record.message;
        else if (Array.isArray(record.message)) {
          message = '参数校验失败';
          detail = (record.message as string[]).map<FieldError>((item) => ({
            field: 'body',
            reason: item,
          }));
        }
        if (record.data !== undefined) detail = record.data;
        if (record.errors !== undefined) detail = record.errors;
      }
    } else if (exception instanceof Error) {
      this.logger.error(`未捕获异常: ${exception.message}`, exception.stack);
    }

    const payload: ApiResponse<unknown> = {
      code,
      message,
      data: detail,
      traceId: request?.traceId ?? '',
    };

    response.status(status).json(payload);
  }
}
