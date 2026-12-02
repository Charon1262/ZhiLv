import { describe, expect, it } from 'vitest';
import { sanitizeAssistantOutput } from '../src/modules/planning/chat/chat-assistant.service';

/**
 * 防幻觉关口：模型输出必须先过这一层。
 * 这些用例模拟「模型编造 / 越界 / 胡来」的典型情形。
 */
const CITIES = ['上海', '杭州', '苏州', '南京'];

function make(overrides: Record<string, unknown>) {
  return { reply: '好的', inferred: [], ...overrides };
}

describe('sanitizeAssistantOutput', () => {
  it('丢弃未开通的城市', () => {
    const result = sanitizeAssistantOutput(make({ destinations: ['北京', '上海'] }), CITIES);
    expect(result?.patch.destinations).toEqual(['上海']);
  });

  it('全部城市都非法时不写入该字段', () => {
    const result = sanitizeAssistantOutput(make({ destinations: ['北京', '西安'] }), CITIES);
    expect(result?.patch.destinations).toBeUndefined();
  });

  it('拒绝过去太久的日期', () => {
    const result = sanitizeAssistantOutput(make({ startDate: '2020-01-01' }), CITIES);
    expect(result?.patch.startDate).toBeUndefined();
  });

  it('拒绝格式不符的日期', () => {
    const result = sanitizeAssistantOutput(make({ startDate: '2026/12/06' }), CITIES);
    expect(result?.patch.startDate).toBeUndefined();
  });

  it('接受近期合法日期', () => {
    const target = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const result = sanitizeAssistantOutput(make({ startDate: target }), CITIES);
    expect(result?.patch.startDate).toBe(target);
  });

  it('天数超出 1–15 范围时丢弃', () => {
    expect(sanitizeAssistantOutput(make({ dayCount: 0 }), CITIES)?.patch.dayCount).toBeUndefined();
    expect(sanitizeAssistantOutput(make({ dayCount: 30 }), CITIES)?.patch.dayCount).toBeUndefined();
    expect(sanitizeAssistantOutput(make({ dayCount: 4 }), CITIES)?.patch.dayCount).toBe(4);
  });

  it('人数为 0 时不写入，成人至少 1 位', () => {
    expect(
      sanitizeAssistantOutput(make({ travelers: { adults: 0, children: 0, elders: 0 } }), CITIES)?.patch
        .travelers,
    ).toBeUndefined();
    expect(
      sanitizeAssistantOutput(make({ travelers: { adults: 0, children: 1, elders: 0 } }), CITIES)?.patch
        .travelers,
    ).toEqual({ adults: 1, children: 1, elders: 0 });
  });

  it('人数上限收敛到 20', () => {
    const result = sanitizeAssistantOutput(make({ travelers: { adults: 99, children: 0, elders: 0 } }), CITIES);
    expect(result?.patch.travelers?.adults).toBe(20);
  });

  it('预算越界或非数字时丢弃', () => {
    expect(sanitizeAssistantOutput(make({ budgetAmount: '50' }), CITIES)?.patch.budgetAmount).toBeUndefined();
    expect(
      sanitizeAssistantOutput(make({ budgetAmount: '999999' }), CITIES)?.patch.budgetAmount,
    ).toBeUndefined();
    expect(sanitizeAssistantOutput(make({ budgetAmount: 'abc' }), CITIES)?.patch.budgetAmount).toBeUndefined();
  });

  it('预算规范成两位小数字符串', () => {
    expect(sanitizeAssistantOutput(make({ budgetAmount: 3500 }), CITIES)?.patch.budgetAmount).toBe('3500.00');
    expect(sanitizeAssistantOutput(make({ budgetAmount: '3500' }), CITIES)?.patch.budgetAmount).toBe('3500.00');
  });

  it('没有回复文本视为无效输出', () => {
    expect(sanitizeAssistantOutput({ destinations: ['上海'] }, CITIES)).toBeNull();
    expect(sanitizeAssistantOutput('不是对象', CITIES)).toBeNull();
    expect(sanitizeAssistantOutput(null, CITIES)).toBeNull();
  });

  it('保留推断说明，最多 5 条', () => {
    const result = sanitizeAssistantOutput(
      make({ inferred: ['a', 'b', 'c', 'd', 'e', 'f', 1, null] }),
      CITIES,
    );
    expect(result?.inferred).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
