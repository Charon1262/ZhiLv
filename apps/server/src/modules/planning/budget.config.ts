/**
 * 交通费率表与金额工具（06 文档 §10.1 / D15）。
 *
 * 费率是产品口径的一部分：地铁按人次固定价（不按里程分区）、公交按人次、打车按起步价 + 里程。
 * 写成常量并允许环境变量覆盖，是为了调价时不用改代码；解析失败一律回退默认值，
 * 避免一个写错的环境变量把整条生成链路搞挂。
 */

/** 「打车」族的方式名：交通耗时服务返回「驾车」，节点上可能存「打车」 */
export const TAXI_MODES: readonly string[] = ['打车', '驾车', '出租'];
/** 交通降级建议允许的目标方式（§10.3 change_transport） */
export const DOWNGRADE_TRANSPORT_MODES: readonly string[] = ['地铁', '公交'];

export interface TransportFareTable {
  /** 步行不计费 */
  walkCost: number;
  /** 公交：元/人次 */
  busPerRide: number;
  /** 地铁：元/人次（简化口径，不分里程） */
  metroPerRide: number;
  /** 打车起步价：元/车 */
  taxiBaseFare: number;
  /** 打车里程价：元/公里 */
  taxiPerKm: number;
  /** 打车每车可坐人数，向上取整算车数 */
  taxiSeatsPerCar: number;
  /** 直线距离 → 打车计价里程的折算系数（路网绕行） */
  taxiDetourFactor: number;
  /** 各方式的平均速度，用于「只有耗时、没有坐标」时反推里程 */
  walkKmh: number;
  metroKmh: number;
  busKmh: number;
  carKmh: number;
  /** 地铁/公交的进出站候车固定开销（分钟），反推里程时扣除 */
  metroFixedMinutes: number;
  /** 打车/驾车的上车固定开销（分钟），反推里程时扣除 */
  carFixedMinutes: number;
}

function readNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export const TRANSPORT_FARE: TransportFareTable = {
  walkCost: 0,
  busPerRide: readNumber('TRANSPORT_FARE_BUS', 2),
  metroPerRide: readNumber('TRANSPORT_FARE_METRO', 3),
  taxiBaseFare: readNumber('TRANSPORT_FARE_TAXI_BASE', 13),
  taxiPerKm: readNumber('TRANSPORT_FARE_TAXI_PER_KM', 2.5),
  taxiSeatsPerCar: Math.max(1, readNumber('TRANSPORT_FARE_TAXI_SEATS_PER_CAR', 2)),
  taxiDetourFactor: readNumber('TRANSPORT_FARE_TAXI_DETOUR_FACTOR', 1.3),
  walkKmh: 4.5,
  metroKmh: 18,
  busKmh: 15,
  carKmh: 25,
  metroFixedMinutes: 8,
  carFixedMinutes: 5,
};

/** 金额统一按两位定点数输出（接口与库都是 numeric(10,2)） */
export function money(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  return (Math.round(value * 100) / 100).toFixed(2);
}

export function isTaxiMode(mode: string | null | undefined): boolean {
  return mode !== null && mode !== undefined && TAXI_MODES.includes(mode);
}

/**
 * 按「方式 + 计价里程 + 人数」算这一段交通费用。
 * 纯函数：不做数据库或网络访问，便于单测与调整口径。
 */
export function calcTransportCost(mode: string, billingKm: number, travelers: number): number {
  const people = Math.max(0, travelers);
  if (people === 0) return 0;

  if (mode === '步行') return TRANSPORT_FARE.walkCost;
  if (mode === '公交') return TRANSPORT_FARE.busPerRide * people;
  if (mode === '地铁') return TRANSPORT_FARE.metroPerRide * people;

  if (isTaxiMode(mode)) {
    const cars = Math.ceil(people / TRANSPORT_FARE.taxiSeatsPerCar);
    const km = Math.max(0, billingKm);
    return cars * (TRANSPORT_FARE.taxiBaseFare + TRANSPORT_FARE.taxiPerKm * km);
  }

  // 未知方式（如未来的城际交通）不建模、不计费，避免凭空多出一笔钱
  return 0;
}

/**
 * 直线距离（公里）→ 计价里程。
 * 打车按路网绕行折算，公交/地铁是人次固定价，里程不参与计价。
 */
export function billingKmOf(mode: string, straightKm: number): number {
  const km = Math.max(0, straightKm);
  return isTaxiMode(mode) ? km * TRANSPORT_FARE.taxiDetourFactor : km;
}

/**
 * 只有耗时、没有坐标时反推路径里程（公里）。
 * 用的是与交通耗时估算一致的均速，属于同一套近似口径；
 * 地图不可用时预算里仍要有交通费，否则超支判断会低报。
 */
export function routeKmFromMinutes(mode: string, minutes: number): number {
  const value = Math.max(0, minutes);
  if (mode === '步行') return (value / 60) * TRANSPORT_FARE.walkKmh;
  if (mode === '公交') return (Math.max(value - TRANSPORT_FARE.metroFixedMinutes, 0) / 60) * TRANSPORT_FARE.busKmh;
  if (mode === '地铁') return (Math.max(value - TRANSPORT_FARE.metroFixedMinutes, 0) / 60) * TRANSPORT_FARE.metroKmh;
  if (isTaxiMode(mode)) return (Math.max(value - TRANSPORT_FARE.carFixedMinutes, 0) / 60) * TRANSPORT_FARE.carKmh;
  return 0;
}
