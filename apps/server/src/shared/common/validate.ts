import { BadRequestException } from '@nestjs/common';
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';
import { ErrorCode } from '@zhilv/contracts';
import type { FieldError } from '@zhilv/contracts';

/**
 * 控制器入口的统一校验：失败时转成 400 + 10001，并带上字段级原因。
 * 与 04.API接口设计.md §1.5 对应。
 * 泛型取 schema 的「输出」类型，带默认值的 schema 也能得到确定类型。
 */
export function parseOrThrow<Output>(
  schema: ZodType<Output, ZodTypeDef, unknown>,
  payload: unknown,
): Output {
  const result = schema.safeParse(payload ?? {});
  if (result.success) return result.data;

  const errors: FieldError[] = formatIssues(result.error);
  throw new BadRequestException({
    code: ErrorCode.ValidationFailed,
    message: '参数校验失败',
    data: { errors },
  });
}

function formatIssues(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : '(root)',
    reason: issue.message,
  }));
}
