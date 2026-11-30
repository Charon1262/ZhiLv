import { Injectable, Logger } from '@nestjs/common';
import type { GeocodeResult } from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';
import { AuditService } from '../../shared/audit/audit.module';
import { AmapGeocodeService } from '../../shared/map/amap-geocode.service';
import { AdminContentRepository } from './admin-content.repository';

/**
 * 批量补全点位坐标。
 * 只写 lat/lng 两个字段——高德返回的名称、地址等一律不落库，
 * 避免把地图服务商的 POI 内容当成自有内容展示。
 */
@Injectable()
export class CoordinateService {
  private readonly logger = new Logger(CoordinateService.name);

  constructor(
    private readonly db: DbService,
    private readonly repo: AdminContentRepository,
    private readonly geocode: AmapGeocodeService,
    private readonly audit: AuditService,
  ) {}

  get configured(): boolean {
    return this.geocode.configured;
  }

  /**
   * 补全缺少坐标的点位。
   * @param limit 单次最多处理多少条，避免一次消耗过多配额
   */
  async fillMissing(limit = 50, adminId?: number): Promise<GeocodeResult> {
    if (!this.configured) {
      return {
        configured: false,
        total: 0,
        filled: 0,
        failed: 0,
        skipped: 0,
        failures: [],
      };
    }

    const { rows } = await this.db.query(
      `select p.id, p.name, p.address, d.name as city
         from poi p
         join destination d on d.id = p.destination_id
        where (p.lat is null or p.lng is null)
          and p.address is not null
          and p.address <> ''
        order by p.id
        limit $1`,
      [limit],
    );

    const targets = rows as Array<{ id: number; name: string; address: string; city: string }>;
    const failures: Array<{ id: number; name: string; reason: string }> = [];
    let filled = 0;
    let skipped = 0;

    for (const poi of targets) {
      // 依次尝试：原始地址 → 城市+地址 → 城市+名称（景点地址常只写到区街，靠名称更准）
      // 每次之间留 250ms，避开高德个人开发者的 QPS 限制
      let point = await this.geocode.geocode(poi.address, poi.city);
      if (!point) {
        await sleep(250);
        point = await this.geocode.geocode(`${poi.city}${poi.address}`, poi.city);
      }
      if (!point) {
        await sleep(250);
        point = await this.geocode.geocode(`${poi.city}${poi.name}`, poi.city);
      }

      if (!point) {
        skipped += 1;
        failures.push({ id: poi.id, name: poi.name, reason: '未匹配到坐标' });
        continue;
      }

      await this.repo.updatePoi(poi.id, { lat: point.lat, lng: point.lng });
      filled += 1;
    }

    if (adminId) {
      await this.audit.record({
        actorId: adminId,
        actorType: 'admin',
        action: 'poi.geocode',
        targetType: 'poi',
        detail: { total: targets.length, filled, skipped },
      });
    }

    this.logger.log(`坐标补全：处理 ${targets.length}，成功 ${filled}，未匹配 ${skipped}`);

    return {
      configured: true,
      total: targets.length,
      filled,
      failed: 0,
      skipped,
      failures: failures.slice(0, 20),
    };
  }
}
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}