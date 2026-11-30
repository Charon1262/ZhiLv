import { describe, expect, it } from 'vitest';
import {
  codeSchema,
  conditionSchema,
  generateTripSchema,
  updateChecklistItemSchema,
  updateProfileSchema,
} from '@zhilv/contracts';

/**
 * 契约校验是服务端的第一道防线：这里错了，脏数据会直接落库。
 * 用例覆盖「合法输入」与「每条规则各一个反例」，防止规则被无意放松。
 */
describe('conditionSchema', () => {
  const valid = {
    destinations: ['上海'],
    startDate: '2026-12-01',
    dayCount: 2,
    travelers: { adults: 2, children: 1, elders: 0 },
    budgetAmount: '4000',
  };

  it('接受合法条件，并补齐默认值', () => {
    const parsed = conditionSchema.parse(valid);
    expect(parsed.destinations).toEqual(['上海']);
    expect(parsed.prefs).toBeUndefined();
  });

  it('追平默认值：children / elders 缺省为 0', () => {
    const parsed = conditionSchema.parse({
      ...valid,
      travelers: { adults: 2 },
    });
    expect(parsed.travelers.children).toBe(0);
    expect(parsed.travelers.elders).toBe(0);
  });

  it('目的地为空数组时报错', () => {
    expect(conditionSchema.safeParse({ ...valid, destinations: [] }).success).toBe(false);
  });

  it('目的地超过 5 个时报错', () => {
    const tooMany = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(conditionSchema.safeParse({ ...valid, destinations: tooMany, dayCount: 6 }).success).toBe(
      false,
    );
  });

  it('日期格式必须是 YYYY-MM-DD', () => {
    expect(conditionSchema.safeParse({ ...valid, startDate: '2026/12/01' }).success).toBe(false);
    expect(conditionSchema.safeParse({ ...valid, startDate: '2026-12-1' }).success).toBe(false);
  });

  it('天数少于目的地数量时报错（约束：一城至少一天）', () => {
    const result = conditionSchema.safeParse({
      ...valid,
      destinations: ['上海', '苏州'],
      dayCount: 1,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain('天数不能少于目的地数量');
    }
  });

  it('天数超出 1–15 范围时报错', () => {
    expect(conditionSchema.safeParse({ ...valid, dayCount: 0 }).success).toBe(false);
    expect(conditionSchema.safeParse({ ...valid, dayCount: 16 }).success).toBe(false);
  });

  it('预算必须是数字字符串，不接受负数或超过两位小数', () => {
    expect(conditionSchema.safeParse({ ...valid, budgetAmount: '4000.50' }).success).toBe(true);
    for (const bad of ['-100', '4,000', '4000.555', 'abc']) {
      expect(conditionSchema.safeParse({ ...valid, budgetAmount: bad }).success).toBe(false);
    }
  });

  it('成人数至少为 1', () => {
    const result = conditionSchema.safeParse({ ...valid, travelers: { adults: 0 } });
    expect(result.success).toBe(false);
  });

  it('缺少必填字段时报错', () => {
    expect(conditionSchema.safeParse({}).success).toBe(false);
  });
});

describe('generateTripSchema', () => {
  const condition = {
    destinations: ['杭州'],
    startDate: '2026-11-29',
    dayCount: 3,
    travelers: { adults: 1, elders: 1 },
    budgetAmount: '5000',
  };

  it('source 缺省为 form', () => {
    expect(generateTripSchema.parse({ condition }).source).toBe('form');
  });

  it('拒绝未知的 source', () => {
    expect(generateTripSchema.safeParse({ source: 'api', condition }).success).toBe(false);
  });

  it('接受 chat 与 import', () => {
    expect(generateTripSchema.safeParse({ source: 'chat', condition }).success).toBe(true);
    expect(generateTripSchema.safeParse({ source: 'import', condition }).success).toBe(true);
  });
});

describe('updateChecklistItemSchema', () => {
  it('只接受布尔值', () => {
    expect(updateChecklistItemSchema.parse({ checked: true }).checked).toBe(true);
    expect(updateChecklistItemSchema.safeParse({ checked: 'true' }).success).toBe(false);
    expect(updateChecklistItemSchema.safeParse({}).success).toBe(false);
  });
});

describe('updateProfileSchema', () => {
  it('昵称去掉首尾空格后不能为空', () => {
    expect(updateProfileSchema.safeParse({ nickname: '  ' }).success).toBe(false);
    expect(updateProfileSchema.parse({ nickname: ' 小明 ' }).nickname).toBe('小明');
  });

  it('昵称最多 20 个字', () => {
    expect(updateProfileSchema.safeParse({ nickname: '一'.repeat(21) }).success).toBe(false);
  });

  it('头像只接受绝对 URL 或以 / 开头的服务端路径', () => {
    expect(updateProfileSchema.safeParse({ avatarUrl: '/api/v1/avatars/4/a.jpg' }).success).toBe(
      true,
    );
    expect(updateProfileSchema.safeParse({ avatarUrl: 'https://cdn.example.com/a.jpg' }).success).toBe(
      true,
    );
    expect(updateProfileSchema.safeParse({ avatarUrl: 'avatars/4/a.jpg' }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('空对象被拒绝：至少要改一项', () => {
    const result = updateProfileSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('至少修改一项');
    }
  });

  it('只传头像（清空）是合法的', () => {
    expect(updateProfileSchema.safeParse({ avatarUrl: null }).success).toBe(true);
  });
});

describe('codeSchema', () => {
  it('必须是 6 位数字', () => {
    expect(codeSchema.parse(' 123456 ')).toBe('123456');
    expect(codeSchema.safeParse('12345').success).toBe(false);
    expect(codeSchema.safeParse('1234567').success).toBe(false);
    expect(codeSchema.safeParse('abcdef').success).toBe(false);
  });
});
