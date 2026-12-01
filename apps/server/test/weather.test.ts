import { describe, expect, it } from 'vitest';
import { describeCode } from '../src/shared/weather/open-meteo.service';

/**
 * WMO 天气码到展示分类的映射。
 * 这张表是前端图标的唯一来源，写错会导致「下雪显示太阳」这类明显错误。
 */
describe('describeCode', () => {
  it('0 为晴', () => {
    expect(describeCode(0)).toEqual({ icon: 'sunny', text: '晴' });
  });

  it('1-2 为多云，3 为阴', () => {
    expect(describeCode(1).icon).toBe('partly');
    expect(describeCode(2).icon).toBe('partly');
    expect(describeCode(3)).toEqual({ icon: 'cloudy', text: '阴' });
  });

  it('45/48 为雾', () => {
    expect(describeCode(45).icon).toBe('fog');
    expect(describeCode(48).icon).toBe('fog');
  });

  it('毛毛雨与雨区分开', () => {
    expect(describeCode(53).icon).toBe('drizzle');
    expect(describeCode(63).icon).toBe('rain');
  });

  it('降雪与阵雪都归为雪', () => {
    expect(describeCode(73).icon).toBe('snow');
    expect(describeCode(86).icon).toBe('snow');
  });

  it('95 以上为雷雨', () => {
    expect(describeCode(95).icon).toBe('thunder');
    expect(describeCode(99).icon).toBe('thunder');
  });

  it('未知码不抛错，回落到阴天', () => {
    expect(describeCode(1000)).toEqual({ icon: 'cloudy', text: '未知' });
  });
});
