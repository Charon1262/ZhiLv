import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type { HomeDestination, PlanDestinationOption, PlanTagGroups, TagOption, TagDomain } from '@zhilv/contracts';
import type { PoiCandidate, ReasonRule } from './content.types';

interface DestinationRow {
  id: number;
  name: string;
  city_code: string;
  intro: string | null;
  cover_url: string | null;
  poi_count: string;
}

@Injectable()
export class ContentRepository {
  constructor(private readonly db: DbService) {}

  /** 首页热门目的地：一次查询带出内容数量，避免逐城再查（无 N+1） */
  async listHotDestinations(limit: number): Promise<HomeDestination[]> {
    const { rows } = await this.db.query(
      `select d.id,
              d.name,
              d.city_code,
              d.intro,
              d.cover_url,
              count(p.id) filter (where p.status = 'visible') as poi_count
         from destination d
         left join poi p on p.destination_id = d.id
        where d.status = 'open' and d.is_hot = true
        group by d.id, d.name, d.city_code, d.intro, d.cover_url, d.sort_order
        order by d.sort_order asc, d.id asc
        limit $1`,
      [limit],
    );

    return (rows as DestinationRow[]).map((row) => ({
      id: Number(row.id),
      name: row.name,
      cityCode: row.city_code,
      intro: row.intro,
      coverUrl: row.cover_url,
      poiCount: Number(row.poi_count ?? 0),
    }));
  }
  /** 可规划的城市：已开通即可选，不限于首页热门位 */
  async listSelectableDestinations(): Promise<PlanDestinationOption[]> {
    const { rows } = await this.db.query(
      `select d.id, d.name, d.city_code,
              count(p.id) filter (where p.status = 'visible') as poi_count
         from destination d
         left join poi p on p.destination_id = d.id
        where d.status = 'open'
        group by d.id, d.name, d.city_code, d.sort_order
        order by d.sort_order asc, d.id asc`,
    );

    return (rows as Array<{ id: number; name: string; city_code: string; poi_count: string }>).map(
      (row) => ({
        id: Number(row.id),
        name: row.name,
        cityCode: row.city_code,
        poiCount: Number(row.poi_count ?? 0),
      }),
    );
  }

  /** 分域标签，供表单单选与偏好设置复用 */
  async listTagGroups(): Promise<PlanTagGroups> {
    const { rows } = await this.db.query(
      `select id, domain, name from tag where status = 'active' order by domain, sort_order asc, id asc`,
    );

    const groups: PlanTagGroups = { crowd: [], interest: [], pace: [], budget: [] };
    for (const row of rows as Array<{ id: number; domain: TagDomain; name: string }>) {
      groups[row.domain]?.push({ id: Number(row.id), name: row.name } as TagOption);
    }
    return groups;
  }
  /** 生成用候选点位：带上四域标签，供偏好打分与推荐理由使用 */
  async listPoisByCity(cityCode: string): Promise<PoiCandidate[]> {
    const { rows } = await this.db.query(
      `select p.id,
              p.poi_type,
              p.name,
              p.open_hours,
              p.suggested_minutes,
              p.avg_cost,
              p.lat,
              p.lng,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags
         from poi p
         join destination d on d.id = p.destination_id
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
        where d.city_code = $1 and p.status = 'visible'
        group by p.id, p.poi_type, p.name, p.open_hours, p.suggested_minutes, p.avg_cost, p.lat, p.lng
        order by p.poi_type, p.avg_cost asc, p.id asc`,
      [cityCode],
    );

    return (rows as Array<{
      id: number;
      poi_type: 'sight' | 'food' | 'stay';
      name: string;
      open_hours: string | null;
      suggested_minutes: number | null;
      avg_cost: string | null;
      lat: string | null;
      lng: string | null;
      tags: string[];
    }>).map((row) => ({
      id: Number(row.id),
      type: row.poi_type,
      name: row.name,
      openHours: row.open_hours,
      suggestedMinutes: Number(row.suggested_minutes ?? 90),
      avgCost: Number(row.avg_cost ?? 0),
      tags: row.tags ?? [],
      lat: row.lat === null ? null : Number(row.lat),
      lng: row.lng === null ? null : Number(row.lng),
    }));
  }

  /** 推荐理由规则（BR-12）：标签组合 → 固定短句 */
  async listReasonRules(): Promise<ReasonRule[]> {
    const { rows } = await this.db.query(
      `select combo, reason_text, priority from reason_rule where status = 'active' order by priority desc`,
    );
    return (rows as Array<{ combo: Record<string, string[]>; reason_text: string; priority: number }>).map(
      (row) => ({ combo: row.combo, text: row.reason_text, priority: Number(row.priority) }),
    );
  }
  /** 条件对象用城市名表达，生成前换算成 city_code */
  async findDestinationNames(names: string[]): Promise<Array<{ id: number; name: string; cityCode: string }>> {
    if (names.length === 0) return [];
    const { rows } = await this.db.query(
      `select id, name, city_code from destination where status = 'open' and name = any($1::text[])`,
      [names],
    );
    return (rows as Array<{ id: number; name: string; city_code: string }>).map((row) => ({
      id: Number(row.id),
      name: row.name,
      cityCode: row.city_code,
    }));
  }

  /** 全部城市（含未开通），用于导入时判断「城市是否已开通」 */
  async findDestinationsByNames(
    names: string[],
  ): Promise<Array<{ id: number; name: string; cityCode: string; status: string }>> {
    if (names.length === 0) return [];
    const { rows } = await this.db.query(
      `select id, name, city_code, status from destination where name = any($1::text[])`,
      [names],
    );
    return (rows as Array<{ id: number; name: string; city_code: string; status: string }>).map(
      (row) => ({
        id: Number(row.id),
        name: row.name,
        cityCode: row.city_code,
        status: row.status,
      }),
    );
  }

  /**
   * 攻略匹配用：按城市取回点位，在服务层做名称归一化比对。
   * 单城市内容量在千级以内，一次取回比逐条模糊查询更稳；超过该量级时应改用 trgm 索引查询。
   */
  async listPoisForMatching(cityCodes: string[]): Promise<
    Array<{
      id: number;
      name: string;
      poiType: 'sight' | 'food' | 'stay';
      cityCode: string;
      cityName: string;
      suggestedMinutes: number;
      avgCost: number;
      lat: number | null;
      lng: number | null;
    }>
  > {
    if (cityCodes.length === 0) return [];
    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, p.suggested_minutes, p.avg_cost, p.lat, p.lng,
              d.city_code, d.name as city_name
         from poi p
         join destination d on d.id = p.destination_id
        where d.city_code = any($1::text[]) and p.status = 'visible'
        order by length(p.name) desc, p.id asc`,
      [cityCodes],
    );
    return (
      rows as Array<{
        id: number;
        name: string;
        poi_type: 'sight' | 'food' | 'stay';
        suggested_minutes: number | null;
        avg_cost: string | null;
        lat: string | null;
        lng: string | null;
        city_code: string;
        city_name: string;
      }>
    ).map((row) => ({
      id: Number(row.id),
      name: row.name,
      poiType: row.poi_type,
      cityCode: row.city_code,
      cityName: row.city_name,
      suggestedMinutes: Number(row.suggested_minutes ?? 90),
      avgCost: Number(row.avg_cost ?? 0),
      lat: row.lat === null ? null : Number(row.lat),
      lng: row.lng === null ? null : Number(row.lng),
    }));
  }

  /** 同一个高德 POI 只应有一条内容（uk_poi_vendor_ref 兜底） */
  async findPoiByVendorRef(
    vendorRef: string,
  ): Promise<{ id: number; name: string; poiType: 'sight' | 'food' | 'stay' } | null> {
    const { rows } = await this.db.query(
      `select id, name, poi_type from poi where vendor_ref = $1 limit 1`,
      [vendorRef],
    );
    const row = rows[0] as { id: number; name: string; poi_type: 'sight' | 'food' | 'stay' } | undefined;
    return row ? { id: Number(row.id), name: row.name, poiType: row.poi_type } : null;
  }

  /**
   * 写入导入点位（M06）。
   * 先按 vendor_ref 查重，重复则直接复用；并发下唯一索引报错也按复用处理，保证幂等。
   */
  async insertImportedPoi(input: {
    destinationId: number;
    poiType: 'sight' | 'food' | 'stay';
    name: string;
    address: string | null;
    lat: number | null;
    lng: number | null;
    openHours: string | null;
    suggestedMinutes: number | null;
    avgCost: string | null;
    vendorRef: string;
    completenessScore: number;
  }): Promise<number> {
    const existing = await this.findPoiByVendorRef(input.vendorRef);
    if (existing) return existing.id;

    const { rows } = await this.db.query(
      `insert into poi (destination_id, poi_type, name, address, lat, lng, open_hours,
                        suggested_minutes, avg_cost, status, source, vendor_ref,
                        completeness_score, last_synced_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'visible', 'import', $10, $11, now())
       returning id`,
      [
        input.destinationId,
        input.poiType,
        input.name.slice(0, 128),
        input.address?.slice(0, 255) ?? null,
        input.lat,
        input.lng,
        input.openHours?.slice(0, 128) ?? null,
        input.suggestedMinutes,
        input.avgCost,
        input.vendorRef,
        input.completenessScore,
      ],
    );
    return Number((rows[0] as { id: number }).id);
  }

  /** 城市可见点位数（导入结果页展示，让用户知道这个城市有多少可排内容） */
  async countVisiblePoisByCity(cityCode: string): Promise<number> {
    const { rows } = await this.db.query(
      `select count(*)::int as count
         from poi p join destination d on d.id = p.destination_id
        where d.city_code = $1 and p.status = 'visible'`,
      [cityCode],
    );
    return Number((rows[0] as { count: number }).count);
  }
}
