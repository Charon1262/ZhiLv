import { Injectable } from '@nestjs/common';
import { AmapPoiService, type AmapPoiDetail } from '../../../shared/map/amap-poi.service';

export type GuidePoiType = 'sight' | 'food' | 'stay';

export interface LibraryPoi {
  id: number;
  name: string;
  poiType: GuidePoiType;
  cityCode: string;
  cityName: string;
  suggestedMinutes: number;
  avgCost: number;
  lat: number | null;
  lng: number | null;
}

export type AmapVerifyState =
  | { state: 'verified'; detail: AmapPoiDetail; type: GuidePoiType }
  | { state: 'unverified'; reason: 'not_found' | 'city_mismatch' | 'type_unmapped' | 'name_mismatch' }
  | { state: 'unavailable' };

/**
 * 名称归一化：只用于比较，不改变展示名。
 * 后缀只去掉「行政/片区」类描述词；博物馆、公园这类是名称主体的一部分，
 * 去掉了会让「苏州博物馆」退化成城市名「苏州」，反而把不同地点判成同一个。
 */
export function normalizeName(name: string): string {
  return name
    .replace(/[（(].*?[)）]/g, '')
    .replace(/[\s\u3000]/g, '')
    .normalize('NFKC')
    .replace(/(风景区|景区|旅游区|历史街区|街区)$/, '')
    .trim();
}

/** 城市名归一化：「上海市」与「上海」视为同一城市 */
export function normalizeCity(name: string): string {
  return normalizeName(name).replace(/(市|地区|自治州|县|区)$/, '');
}

/**
 * 名称是否可视为同一地点：
 * ① 归一化后完全相等；② 一方包含另一方且短者 ≥4 字；③ 字符 bigram Dice 系数 ≥0.8。
 * 阈值偏保守：宁可标「未核实」让用户判断，也不把两个不同地点合并。
 */
export function namesMatch(a: string, b: string): boolean {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return false;
  if (left === right) return true;

  const shorter = left.length <= right.length ? left : right;
  const longer = shorter === left ? right : left;
  if (shorter.length >= 4 && longer.includes(shorter)) return true;

  return diceCoefficient(left, right) >= 0.8;
}

/** 字符 bigram Dice 系数，范围 0–1 */
export function diceCoefficient(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const grams = (text: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < text.length - 1; i += 1) {
      const gram = text.slice(i, i + 2);
      map.set(gram, (map.get(gram) ?? 0) + 1);
    }
    return map;
  };

  const left = grams(a);
  const right = grams(b);
  let overlap = 0;
  for (const [gram, count] of left) {
    const other = right.get(gram);
    if (other) overlap += Math.min(count, other);
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

/** 高德分类码/分类文本 → 我们的三类；映射不到返回 null（该点位不入库） */
export function mapAmapType(typecode: string | null): GuidePoiType | null {
  if (!typecode) return null;

  const digits = typecode.match(/\d{2}/)?.[0];
  if (digits) {
    if (digits === '11' || digits === '08') return 'sight';
    if (digits === '05') return 'food';
    if (digits === '10') return 'stay';
    return null;
  }

  // 少数返回只有中文分类文本，按关键词兜底
  if (/餐饮|餐厅|美食|小吃|咖啡/.test(typecode)) return 'food';
  if (/住宿|宾馆|酒店|民宿/.test(typecode)) return 'stay';
  if (/风景|公园|广场|名胜|博物馆|纪念馆|寺|景区|步行街/.test(typecode)) return 'sight';
  return null;
}

/**
 * 攻略点位核验（M06）。
 * 先与内容库比对（命中即复用，省一次高德调用），再走地图核验。
 * 核验只读，不写库；入库发生在用户确认之后。
 */
@Injectable()
export class GuideVerifyService {
  constructor(private readonly amap: AmapPoiService) {}

  get amapConfigured(): boolean {
    return this.amap.configured;
  }

  /** 内容库中是否已有同名点位（同城、同类型优先） */
  matchLibrary(
    name: string,
    type: GuidePoiType,
    cityCode: string | null,
    library: LibraryPoi[],
  ): LibraryPoi | null {
    const candidates = library.filter((poi) => !cityCode || poi.cityCode === cityCode);
    const matched = candidates.find((poi) => namesMatch(name, poi.name));
    if (!matched) return null;

    // 类型不一致时不直接复用：同名的「XX公园」与「XX公园餐厅」不是一回事
    return matched.poiType === type ? matched : null;
  }

  /** 高德核验单个点位：名称、城市、类型三者都要通过 */
  async verifyByAmap(
    name: string,
    cityName: string,
    modelType: GuidePoiType,
  ): Promise<AmapVerifyState> {
    const lookup = await this.amap.lookup(name, cityName);
    if (lookup.state === 'unavailable') return { state: 'unavailable' };
    if (lookup.state === 'not_found') return { state: 'unverified', reason: 'not_found' };

    const detail = lookup.detail;
    if (!namesMatch(name, detail.name)) {
      return { state: 'unverified', reason: 'name_mismatch' };
    }
    if (detail.cityName && normalizeCity(detail.cityName) !== normalizeCity(cityName)) {
      return { state: 'unverified', reason: 'city_mismatch' };
    }

    const mapped = mapAmapType(detail.typecode);
    if (!mapped) return { state: 'unverified', reason: 'type_unmapped' };

    return { state: 'verified', detail, type: mapped };
  }
}
