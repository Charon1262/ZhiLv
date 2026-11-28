/**
 * 接口通用返回结构。
 * 约定见 docs/design/04.API接口设计.md §1.3：
 *   code = 0 才是业务成功；HTTP 200 不代表成功。
 */

export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
  traceId: string;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
  sort?: string;
}

/** 字段级校验错误（HTTP 400 / code 10001） */
export interface FieldError {
  field: string;
  reason: string;
}
