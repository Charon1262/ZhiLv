import type { Coordinate } from '@zhilv/contracts';

/** 高德 URI 支持的出行方式，仅作为打开时的默认方式，用户可在地图内切换 */
export type NavMode = 'walk' | 'bus' | 'car';

/**
 * 节点交通方式 → 导航初始方式。
 * 城际交通（train / flight）没有对应的 URI 模式，退回驾车由高德自行判断。
 */
export function navModeOf(transportMode: string | null | undefined): NavMode {
  switch (transportMode) {
    case 'walk':
      return 'walk';
    case 'metro':
    case 'bus':
      return 'bus';
    default:
      return 'car';
  }
}

/**
 * 高德导航 URI（09 §5.1）。
 *
 * - 不传 from：移动端由高德 App 自动取当前位置，知旅因此不需要任何定位能力；
 * - coordinate=gaode：显式声明 GCJ-02，避免高德按其它坐标系解释（BR-21）；
 * - callnative=1：尝试唤起 App，未安装则留在高德 H5。
 *
 * 查询串手工拼接而不是用 URLSearchParams：后者会把已编码的名称二次编码，
 * 中文点位名会变成一串 %25 开头的乱码。
 */
export function buildAmapNavigationUrl(input: {
  name: string;
  coordinate: Coordinate;
  mode?: NavMode;
}): string {
  const { name, coordinate, mode = 'car' } = input;
  const to = `${coordinate.lng},${coordinate.lat},${encodeURIComponent(name)}`;
  return (
    'https://uri.amap.com/navigation' +
    `?to=${to}&mode=${mode}&callnative=1&coordinate=gaode&src=zhilv`
  );
}
