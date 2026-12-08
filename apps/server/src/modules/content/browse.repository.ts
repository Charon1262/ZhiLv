import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type {
  DestinationItem,
  PoiCard,
  PoiDetail,
  PoiExternalLink,
  TagGroupsResponse,
  TipCard,
} from '@zhilv/contracts';

interface PoiRow {
  id: number;
  name: string;
  poi_type: string;
  address: string | null;
  open_hours: string | null;
  suggested_minutes: number | null;
  avg_cost: string;
  cover_url: string | null;
  /** 已审核通过的介绍；未上线为 null（设计 08 §7） */
  intro: string | null;
  /** 高德 POI id，详情页取图时优先按它精确检索 */
  vendor_ref: string | null;
  destination_id: number;
  destination_name: string;
  city_code: string;
  tags: string[];
}

/** 详情页仓储层返回值：图片由 service 实时拼装，不在库里 */
export interface PoiDetailRow
  extends Omit<PoiDetail, 'favorited' | 'photos'> {
  /** 取图所需的检索条件；不对外返回 */
  photoQuery: { name: string; cityName: string; vendorRef: string | null };
}

/** 列表卡片取封面的候选行 */
export interface PoiCoverCandidate {
  id: string;
  name: string;
  city_name: string;
  vendor_ref: string | null;
}

@Injectable()
export class BrowseRepository {
  constructor(private readonly db: DbService) {}

  async listDestinations(): Promise<DestinationItem[]> {
    const { rows } = await this.db.query(
      `select d.id, d.name, d.city_code, d.province, d.intro, d.cover_url,
              count(p.id) filter (where p.status = 'visible') as poi_count
         from destination d
         left join poi p on p.destination_id = d.id
        where d.status = 'open'
        group by d.id
        order by d.is_hot desc, d.sort_order asc, d.id asc`,
    );
    return (rows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      cityCode: String(row.city_code),
      province: (row.province as string | null) ?? null,
      intro: (row.intro as string | null) ?? null,
      coverUrl: (row.cover_url as string | null) ?? null,
      poiCount: Number(row.poi_count ?? 0),
    }));
  }

  async listPoisByDestination(
    destinationId: number,
    poiType?: string,
  ): Promise<PoiCard[]> {
    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, p.address, p.open_hours, p.suggested_minutes,
              p.avg_cost, p.cover_url, p.destination_id,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags
         from poi p
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
        where p.destination_id = $1
          and p.status = 'visible'
          and ($2::text is null or p.poi_type = $2)
        group by p.id
        order by p.poi_type asc, p.avg_cost asc, p.id asc`,
      [destinationId, poiType ?? null],
    );
    return (rows as Array<Record<string, unknown>>).map((row) => this.toCard(row));
  }

  async findPoiDetail(poiId: number): Promise<PoiDetailRow | null> {
    const { rows } = await this.db.query(
      `select p.id, p.name, p.poi_type, p.address, p.open_hours, p.suggested_minutes,
              p.avg_cost, p.cover_url, p.intro, p.vendor_ref, p.destination_id,
              d.name as destination_name, d.city_code,
              coalesce(array_agg(distinct t.name) filter (where t.name is not null), '{}') as tags
         from poi p
         join destination d on d.id = p.destination_id
         left join poi_tag pt on pt.poi_id = p.id
         left join tag t on t.id = pt.tag_id
        where p.id = $1 and p.status = 'visible'
        group by p.id, d.name, d.city_code`,
      [poiId],
    );
    if (rows.length === 0) return null;

    const row = rows[0] as PoiRow;
    const links = await this.listLinks(poiId);
    const tips = await this.listTipsForPoi(poiId);

    return {
      ...this.toCard(row),
      intro: (row.intro ?? '').trim() || null,
      destination: {
        id: Number(row.destination_id),
        name: row.destination_name,
        cityCode: row.city_code,
      },
      links,
      tips,
      photoQuery: {
        name: row.name,
        // 名称检索时用高德习惯的城市名（destination.name 即「上海市」这类）
        cityName: row.destination_name,
        vendorRef: row.vendor_ref ?? null,
      },
    };
  }

  async listLinks(poiId: number): Promise<PoiExternalLink[]> {
    const { rows } = await this.db.query(
      `select platform, url, link_type from external_link
        where poi_id = $1 and status <> 'invalid' order by id asc`,
      [poiId],
    );
    return (rows as Array<{ platform: string; url: string; link_type: string }>).map((row) => ({
      platform: row.platform,
      url: row.url,
      linkType: row.link_type,
    }));
  }

  /** 点位详情页的贴士：直接挂在该点位上的 */
  async listTipsForPoi(poiId: number): Promise<TipCard[]> {
    const { rows } = await this.db.query(
      `select t.id, t.title, t.content, t.image_url
         from tip t
         join tip_target tt on tt.tip_id = t.id
        where t.status = 'online' and tt.target_type = 'poi' and tt.target_id = $1
        order by t.id asc limit 3`,
      [poiId],
    );
    return (rows as Array<{ id: number; title: string; content: string; image_url: string | null }>).map(
      (row) => ({
        id: Number(row.id),
        title: row.title,
        content: row.content,
        imageUrl: row.image_url,
      }),
    );
  }

  async listTagGroups(): Promise<TagGroupsResponse> {
    const { rows } = await this.db.query(
      `select id, domain, name from tag where status = 'active' order by domain, sort_order, id`,
    );
    const groups: TagGroupsResponse = { crowd: [], interest: [], pace: [], budget: [] };
    for (const row of rows as Array<{ id: number; domain: keyof TagGroupsResponse; name: string }>) {
      groups[row.domain]?.push({ id: Number(row.id), name: row.name });
    }
    return groups;
  }

  /**
   * 列表卡片封面候选：只取可见且没有自有封面的点位（有图的不浪费配额）。
   * 一次最多 limit 个，调用方已按 6 个截断。
   */
  async listCoverCandidatesByIds(ids: number[], limit: number): Promise<PoiCoverCandidate[]> {
    if (ids.length === 0) return [];
    const { rows } = await this.db.query(
      `select p.id, p.name, d.name as city_name, p.vendor_ref
         from poi p
         join destination d on d.id = p.destination_id
        where p.id = any($1::bigint[])
          and p.status = 'visible'
          and (p.cover_url is null or p.cover_url = '')
        order by p.id
        limit $2`,
      [ids, limit],
    );
    return rows as PoiCoverCandidate[];
  }

  private toCard(row: Record<string, unknown> | PoiRow): PoiCard {
    return {
      id: Number(row.id),
      name: String(row.name),
      poiType: String(row.poi_type),
      address: (row.address as string | null) ?? null,
      openHours: (row.open_hours as string | null) ?? null,
      suggestedMinutes: row.suggested_minutes == null ? null : Number(row.suggested_minutes),
      avgCost: Number(row.avg_cost ?? 0).toFixed(2),
      coverUrl: (row.cover_url as string | null) ?? null,
      tags: (row.tags as string[]) ?? [],
    };
  }
}
