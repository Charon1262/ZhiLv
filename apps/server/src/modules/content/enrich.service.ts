import { Injectable, Logger } from '@nestjs/common';
import type { EnrichResult } from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';
import { AuditService } from '../../shared/audit/audit.module';
import { AmapPoiService } from '../../shared/map/amap-poi.service';

/** open_hours 列宽 128，高德的营业时间可能远超，需要裁剪 */
const HOURS_MAX = 128;

@Injectable()
export class EnrichService {
  private readonly logger = new Logger(EnrichService.name);

  constructor(
    private readonly db: DbService,
    private readonly amap: AmapPoiService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 用高德补齐内容缺失字段，并把高德地点页写成外部链接。
   *
   * 只补「空的」字段：已有值一律不覆盖，避免把人工校对过的内容冲掉。
   * 名称/评分/图片不落库——那是第三方内容，只能跳转不能复制。
   */
  async enrich(limit = 50, adminId?: number): Promise<EnrichResult> {
    if (!this.amap.configured) {
      return {
        configured: false,
        total: 0,
        addressFilled: 0,
        hoursFilled: 0,
        linksAdded: 0,
        missed: [],
      };
    }

    const { rows } = await this.db.query(
      `select p.id, p.name, p.address, p.open_hours, d.name as city
         from poi p
         join destination d on d.id = p.destination_id
        where p.address is null
           or p.open_hours is null
           or not exists (select 1 from external_link l where l.poi_id = p.id)
        order by p.id
        limit $1`,
      [limit],
    );

    const targets = rows as Array<{
      id: number;
      name: string;
      address: string | null;
      open_hours: string | null;
      city: string;
    }>;

    const result: EnrichResult = {
      configured: true,
      total: targets.length,
      addressFilled: 0,
      hoursFilled: 0,
      linksAdded: 0,
      missed: [],
    };

    for (const poi of targets) {
      const detail = await this.amap.search(poi.name, poi.city);
      if (!detail) {
        result.missed.push({ id: poi.id, name: poi.name });
        continue;
      }

      // 逐字段判断，避免覆盖已有值
      if (!poi.address && detail.address) {
        await this.db.query(`update poi set address = $2, updated_at = now() where id = $1`, [
          poi.id,
          detail.address.slice(0, 255),
        ]);
        result.addressFilled += 1;
      }

      if (!poi.open_hours && detail.openHours) {
        await this.db.query(`update poi set open_hours = $2, updated_at = now() where id = $1`, [
          poi.id,
          trimHours(detail.openHours),
        ]);
        result.hoursFilled += 1;
      }

      // 记录来源：vendor_ref + 同步时间 + 原始字段，便于追溯
      await this.db.query(
        `update poi
            set vendor_ref = coalesce(vendor_ref, $2),
                last_synced_at = now(),
                extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object(
                  'amap', jsonb_build_object('poiId', $2::text, 'fetchedAt', now())
                ),
                updated_at = now()
          where id = $1`,
        [poi.id, detail.id],
      );

      // 外部链接只写一条高德地点页，已存在则不重复
      const { rowCount } = await this.db.query(
        `insert into external_link (poi_id, platform, url, link_type, status)
         select $1, '高德地图', $2, 'info', 'unknown'
          where not exists (
            select 1 from external_link where poi_id = $1 and platform = '高德地图'
          )`,
        [poi.id, detail.pageUrl],
      );
      result.linksAdded += rowCount ?? 0;

      await sleep(260); // 避开高德 QPS 限制
    }

    if (adminId) {
      await this.audit.record({
        actorId: adminId,
        actorType: 'admin',
        action: 'poi.enrich',
        targetType: 'poi',
        detail: {
          total: result.total,
          addressFilled: result.addressFilled,
          hoursFilled: result.hoursFilled,
          linksAdded: result.linksAdded,
          missed: result.missed.length,
        },
      });
    }

    this.logger.log(
      `内容补全：处理 ${result.total}，地址 ${result.addressFilled}，营业时间 ${result.hoursFilled}，外链 ${result.linksAdded}，未匹配 ${result.missed.length}`,
    );
    return result;
  }
}

/** 高德的营业时间可能带一长串节假日说明，只保留第一段 */
function trimHours(raw: string): string {
  const first = raw.split(/[；;]/)[0]?.trim() || raw.trim();
  return first.length > HOURS_MAX ? `${first.slice(0, HOURS_MAX - 1)}…` : first;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
