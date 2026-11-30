import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@zhilv/contracts';
import type {
  AdminIdentity,
  ImportApplyResult,
  ImportPreviewResult,
  ImportRow,
} from '@zhilv/contracts';
import { DbService } from '../../shared/db/db.module';
import { AuditService } from '../../shared/audit/audit.module';
import { AdminContentRepository } from './admin-content.repository';
import { parseCsv } from './csv';

/** 中文表头 → 内部字段 */
const HEADER_ALIAS: Record<string, string> = {
  城市: 'city',
  类型: 'poiType',
  名称: 'name',
  地址: 'address',
  开放时间: 'openHours',
  营业时间: 'openHours',
  建议时长: 'suggestedMinutes',
  建议分钟: 'suggestedMinutes',
  人均价格: 'avgCost',
  人均: 'avgCost',
  价格: 'avgCost',
  标签: 'tags',
  封面图: 'coverUrl',
  封面: 'coverUrl',
  纬度: 'lat',
  经度: 'lng',
  状态: 'status',
};

/** 类型可写中文或英文 */
const TYPE_MAP: Record<string, string> = {
  景点: 'sight',
  景区: 'sight',
  sight: 'sight',
  餐饮: 'food',
  餐厅: 'food',
  美食: 'food',
  food: 'food',
  住宿: 'stay',
  酒店: 'stay',
  stay: 'stay',
};

const STATUS_MAP: Record<string, 'visible' | 'offline'> = {
  上架: 'visible',
  已上架: 'visible',
  visible: 'visible',
  下架: 'offline',
  已下架: 'offline',
  offline: 'offline',
};

@Injectable()
export class AdminImportService {
  private readonly logger = new Logger(AdminImportService.name);

  constructor(
    private readonly db: DbService,
    private readonly repo: AdminContentRepository,
    private readonly audit: AuditService,
  ) {}

  /** 预览：只解析和校验，不写库 */
  async preview(csv: string, updateExisting = false): Promise<ImportPreviewResult> {
    const parsed = await this.parseAndValidate(csv, updateExisting);
    return {
      total: parsed.rows.length,
      valid: parsed.rows.filter((row) => row.errors.length === 0).length,
      invalid: parsed.rows.filter((row) => row.errors.length > 0).length,
      unknownCities: parsed.unknownCities,
      unknownTags: parsed.unknownTags,
      rows: parsed.rows,
    };
  }

  /** 执行导入：只有校验通过的行才会写库 */
  async apply(
    csv: string,
    admin: AdminIdentity,
    updateExisting = false,
  ): Promise<ImportApplyResult> {
    const parsed = await this.parseAndValidate(csv, updateExisting);
    const result: ImportApplyResult = {
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    };

    for (const row of parsed.rows) {
      if (row.errors.length > 0) {
        result.failed += 1;
        result.errors.push({ line: row.line, reason: row.errors.join('；') });
        continue;
      }

      try {
        if (row.action === 'skip') {
          result.skipped += 1;
          continue;
        }

        const destinationId = parsed.cityIdOf.get(row.city) as number;

        if (row.action === 'update' && row.existingId) {
          await this.repo.updatePoi(row.existingId, {
            name: row.name,
            address: row.address,
            openHours: row.openHours,
            suggestedMinutes: row.suggestedMinutes,
            avgCost: row.avgCost,
            coverUrl: row.coverUrl,
            lat: row.lat,
            lng: row.lng,
          });
          await this.repo.setPoiStatus(row.existingId, row.status);
          await this.attachTags(row.existingId, row.tags, parsed.tagIdOf);
          result.updated += 1;
          continue;
        }

        const poiId = await this.repo.createPoi({
          destinationId,
          poiType: row.poiType,
          name: row.name,
          address: row.address ?? undefined,
          openHours: row.openHours ?? undefined,
          suggestedMinutes: row.suggestedMinutes ?? undefined,
          avgCost: row.avgCost,
          source: 'import',
        });
        await this.repo.updatePoi(poiId, {
          coverUrl: row.coverUrl,
          lat: row.lat,
          lng: row.lng,
        });
        await this.repo.setPoiStatus(poiId, row.status);
        await this.attachTags(poiId, row.tags, parsed.tagIdOf);
        result.created += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({
          line: row.line,
          reason: (error as Error).message || '写入失败',
        });
      }
    }

    await this.audit.record({
      actorId: admin.id,
      actorType: 'admin',
      action: 'poi.import',
      targetType: 'poi',
      detail: {
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
        failed: result.failed,
      },
    });

    this.logger.log(
      `内容导入完成 新增=${result.created} 更新=${result.updated} 跳过=${result.skipped} 失败=${result.failed}`,
    );
    return result;
  }

  /** 把标签名映射成 id 后挂载，未知标签直接忽略 */
  private async attachTags(
    poiId: number,
    tagNames: string[],
    tagIdOf: Map<string, number>,
  ): Promise<void> {
    if (tagNames.length === 0) return;
    const ids = tagNames
      .map((name) => tagIdOf.get(name))
      .filter((id): id is number => typeof id === 'number');
    await this.repo.replaceTags(poiId, ids);
  }

  private async parseAndValidate(
    csv: string,
    updateExisting = false,
  ): Promise<{
    rows: ImportRow[];
    unknownCities: string[];
    unknownTags: string[];
    cityIdOf: Map<string, number>;
    tagIdOf: Map<string, number>;
  }> {
    const table = parseCsv(csv);
    if (table.length === 0) {
      throw new BadRequestException({ code: ErrorCode.ValidationFailed, message: 'CSV 内容为空' });
    }

    const header = table[0].map((cell) => cell.trim());
    const mapping = header.map((cell) => HEADER_ALIAS[cell] ?? '');
    if (!mapping.includes('name') || !mapping.includes('city') || !mapping.includes('poiType')) {
      throw new BadRequestException({
        code: ErrorCode.ValidationFailed,
        message: '缺少必需列：城市、类型、名称',
      });
    }

    // 城市与标签一次性查出来，避免逐行查库
    const { rows: cityRows } = await this.db.query(`select id, name from destination`);
    const cityIdOf = new Map<string, number>(
      (cityRows as Array<{ id: number; name: string }>).map((row) => [row.name, Number(row.id)]),
    );

    const { rows: tagRows } = await this.db.query(`select id, name from tag where status = 'active'`);
    const tagIdOf = new Map<string, number>(
      (tagRows as Array<{ id: number; name: string }>).map((row) => [row.name, Number(row.id)]),
    );

    // 已存在内容：按「城市 + 名称」判重
    const { rows: existingRows } = await this.db.query(
      `select p.id, p.name, d.name as city from poi p join destination d on d.id = p.destination_id`,
    );
    const existingOf = new Map<string, number>(
      (existingRows as Array<{ id: number; name: string; city: string }>).map((row) => [
        `${row.city}::${row.name}`,
        Number(row.id),
      ]),
    );

    const unknownCities = new Set<string>();
    const unknownTags = new Set<string>();
    const rows: ImportRow[] = [];

    for (let i = 1; i < table.length; i += 1) {
      const cells = table[i];
      const get = (field: string): string => {
        const index = mapping.indexOf(field);
        return index >= 0 ? (cells[index] ?? '').trim() : '';
      };

      const city = get('city');
      const typeRaw = get('poiType');
      const name = get('name');
      const errors: string[] = [];

      if (!city) errors.push('城市为空');
      else if (!cityIdOf.has(city)) {
        errors.push(`城市「${city}」未开通`);
        unknownCities.add(city);
      }

      const poiType = TYPE_MAP[typeRaw] ?? '';
      if (!typeRaw) errors.push('类型为空');
      else if (!poiType) errors.push(`类型「${typeRaw}」不支持（填 景点/餐饮/住宿）`);

      if (!name) errors.push('名称为空');

      const minutesRaw = get('suggestedMinutes');
      let suggestedMinutes: number | null = null;
      if (minutesRaw) {
        const value = Number(minutesRaw);
        if (!Number.isFinite(value) || value < 0 || value > 720) {
          errors.push('建议时长需为 0–720 的整数');
        } else {
          suggestedMinutes = Math.round(value);
        }
      }

      const costRaw = get('avgCost').replace(/[¥￥,\s]/g, '');
      let avgCost = '0';
      if (costRaw) {
        const value = Number(costRaw);
        if (!Number.isFinite(value) || value < 0) errors.push('人均价格需为数字');
        else avgCost = value.toFixed(2);
      }

      const tags = get('tags')
        .split(/[|,，;；、]/)
        .map((tag) => tag.trim())
        .filter(Boolean);
      for (const tag of tags) {
        if (!tagIdOf.has(tag)) unknownTags.add(tag);
      }

      const status = STATUS_MAP[get('status')] ?? 'visible';
      const coverUrl = get('coverUrl') || null;

      // 经纬度可选；两个都给才生效，避免只填一半导致点位飞到海里
      const latRaw = get('lat');
      const lngRaw = get('lng');
      let lat: number | null = null;
      let lng: number | null = null;
      if (latRaw && lngRaw) {
        const latValue = Number(latRaw);
        const lngValue = Number(lngRaw);
        if (!Number.isFinite(latValue) || latValue < -90 || latValue > 90) {
          errors.push('纬度需在 -90 ~ 90 之间');
        } else if (!Number.isFinite(lngValue) || lngValue < -180 || lngValue > 180) {
          errors.push('经度需在 -180 ~ 180 之间');
        } else {
          lat = latValue;
          lng = lngValue;
        }
      } else if (latRaw || lngRaw) {
        errors.push('经纬度需同时填写');
      }

      const key = `${city}::${name}`;
      const existingId = existingOf.get(key) ?? null;
      const action: ImportRow['action'] = existingId
        ? updateExisting
          ? 'update'
          : 'skip'
        : 'create';

      rows.push({
        line: i + 1,
        city,
        poiType,
        name,
        address: get('address') || null,
        openHours: get('openHours') || null,
        suggestedMinutes,
        avgCost,
        tags,
        coverUrl,
        status,
        lat,
        lng,
        errors,
        action,
        existingId: existingId ?? null,
      });
    }

    return {
      rows,
      unknownCities: [...unknownCities],
      unknownTags: [...unknownTags],
      cityIdOf,
      tagIdOf,
    };
  }
}
