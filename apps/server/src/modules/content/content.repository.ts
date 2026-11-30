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
  /** 攻略匹配用：全部上架点位（含城市名） */
  async listAllVisiblePois(): Promise<
    Array<{ id: number; name: string; cityCode: string; cityName: string; suggestedMinutes: number }>
  > {
    const { rows } = await this.db.query(
      `select p.id, p.name, d.city_code, d.name as city_name, p.suggested_minutes
         from poi p
         join destination d on d.id = p.destination_id
        where p.status = 'visible'
        order by length(p.name) desc, p.id asc`,
    );
    return (rows as Array<{
      id: number;
      name: string;
      city_code: string;
      city_name: string;
      suggested_minutes: number | null;
    }>).map((row) => ({
      id: Number(row.id),
      name: row.name,
      cityCode: row.city_code,
      cityName: row.city_name,
      suggestedMinutes: Number(row.suggested_minutes ?? 90),
    }));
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
}
