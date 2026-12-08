/**
 * 埋点上报契约（M20，见 docs/design/04.API接口设计.md §3.21）。
 *
 * 前端只能上报白名单内的事件；事件清单的任何增删改须走 FR-DATA-03 评审，
 * 不得由前端或某个模块单方面新增。
 */

import { z } from 'zod';

/** 白名单（本次冻结，按 04 §3.21 与 PRD 4.21 对齐） */
export const ANALYTICS_EVENT_NAMES = [
  'page_view',
  'poi_view',
  'outlink_clicked',
  'map_expanded',
  'node_navigate_clicked',
  'map_load_failed',
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number];

/**
 * 允许匿名上报的事件（API-02：匿名只接受浏览类事件）。
 *
 * `outlink_clicked` 一并放行：点位详情页本身免登录可访问，若要求登录才能统计，
 * 匿名流量的导流数据会整体丢失（2026-12-08 产品确认放开）。
 */
export const ANONYMOUS_EVENT_NAMES: readonly AnalyticsEventName[] = [
  'page_view',
  'poi_view',
  'outlink_clicked',
];

/** props 的键与体积上限：埋点不该变成第二个业务接口 */
export const ANALYTICS_PROPS_MAX_KEYS = 32;
export const ANALYTICS_PROPS_MAX_BYTES = 1024;

const propsValueSchema = z.union([
  z.string().max(128),
  z.number().finite(),
  z.boolean(),
]);

export const analyticsEventSchema = z.object({
  eventName: z.enum(ANALYTICS_EVENT_NAMES),
  /** 关联行程，仅用于聚合；不可见时服务端丢弃该字段但保留事件 */
  tripId: z.number().int().positive().optional(),
  props: z.record(propsValueSchema).optional(),
}).superRefine((value, ctx) => {
  const props = value.props;
  if (!props) return;

  const keys = Object.keys(props);
  if (keys.length > ANALYTICS_PROPS_MAX_KEYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['props'],
      message: `埋点字段最多 ${ANALYTICS_PROPS_MAX_KEYS} 个`,
    });
  }

  // 按 UTF-8 字节数算，避免中文键把体积撑大
  const bytes = utf8ByteLength(JSON.stringify(props));
  if (bytes > ANALYTICS_PROPS_MAX_BYTES) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['props'],
      message: `埋点字段最大 ${ANALYTICS_PROPS_MAX_BYTES} 字节`,
    });
  }
});

export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

/** 上报结果：客户端不依赖它（sendBeacon 忽略响应），保留给联调与测试 */
export interface AnalyticsEventAccepted {
  accepted: boolean;
}

/** 手算 UTF-8 字节数：契约包同时给浏览器与 Node 用，不依赖 Buffer/TextEncoder */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}
