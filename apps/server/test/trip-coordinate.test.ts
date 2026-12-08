import { describe, expect, it } from 'vitest';
import { toCoordinate } from '../src/modules/planning/trip.service';

/**
 * 坐标是这次唯一的后端输出变更，边界比正常路径更重要：
 * numeric 转字符串、只给一半、越界值三种情况都不能漏。
 */
describe('toCoordinate', () => {
  it('两列都有值时才输出数字坐标', () => {
    expect(toCoordinate('31.228400', '121.475600')).toEqual({ lat: 31.2284, lng: 121.4756 });
  });

  it('缺任意一列都返回 null（宁可不出坐标，也不把 0 当经度）', () => {
    expect(toCoordinate('31.228400', null)).toBeNull();
    expect(toCoordinate(null, '121.475600')).toBeNull();
    expect(toCoordinate(null, null)).toBeNull();
  });

  it('越界或非数字返回 null，而不是把脏数据透出去', () => {
    expect(toCoordinate('91', '121')).toBeNull();
    expect(toCoordinate('-90.5', '121')).toBeNull();
    expect(toCoordinate('31', '181')).toBeNull();
    expect(toCoordinate('abc', '121')).toBeNull();
  });

  it('边界值本身可用', () => {
    expect(toCoordinate('90', '-180')).toEqual({ lat: 90, lng: -180 });
  });
});
