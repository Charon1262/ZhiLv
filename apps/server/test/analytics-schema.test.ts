import { describe, expect, it } from 'vitest';
import {
  ANALYTICS_PROPS_MAX_BYTES,
  ANALYTICS_PROPS_MAX_KEYS,
  analyticsEventSchema,
  ANONYMOUS_EVENT_NAMES,
} from '@zhilv/contracts';

/** 白名单与体积上限是埋点端点的第一道闸门，契约层就要挡住 */
describe('analyticsEventSchema', () => {
  it('接受白名单事件', () => {
    expect(analyticsEventSchema.safeParse({ eventName: 'map_expanded' }).success).toBe(true);
  });

  it('拒绝白名单外的事件名（不允许前端私自新增）', () => {
    expect(analyticsEventSchema.safeParse({ eventName: 'whatever_clicked' }).success).toBe(false);
  });

  it('拒绝超过上限的键数量', () => {
    const props: Record<string, number> = {};
    for (let index = 0; index <= ANALYTICS_PROPS_MAX_KEYS; index += 1) props[`k${index}`] = index;

    expect(analyticsEventSchema.safeParse({ eventName: 'page_view', props }).success).toBe(false);
  });

  it('拒绝超过上限的体积（按 UTF-8 字节算）', () => {
    const longText = '中'.repeat(Math.ceil(ANALYTICS_PROPS_MAX_BYTES / 3) + 10);
    const result = analyticsEventSchema.safeParse({
      eventName: 'page_view',
      props: { path: longText.slice(0, 128), note: longText.slice(0, 128), extra: longText.slice(0, 128) },
    });
    expect(result.success).toBe(false);
  });

  it('拒绝嵌套对象等非扁平值', () => {
    expect(
      analyticsEventSchema.safeParse({ eventName: 'page_view', props: { nested: { a: 1 } } }).success,
    ).toBe(false);
  });

  it('匿名白名单只含浏览与跳转类事件', () => {
    expect([...ANONYMOUS_EVENT_NAMES].sort()).toEqual(['outlink_clicked', 'page_view', 'poi_view']);
  });
});
