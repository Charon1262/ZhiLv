import { Injectable, Logger } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import { TripRepository } from './trip.repository';
import type { ChecklistCategory } from '@zhilv/contracts';

interface Draft {
  category: ChecklistCategory;
  title: string;
  note?: string;
}

interface ConditionLike {
  destinations?: string[];
  startDate?: string;
  dayCount?: number;
  travelers?: { adults?: number; children?: number; elders?: number };
}

/**
 * 行前准备清单生成。
 *
 * 全部规则可解释：每条都来自行程条件（城市数、天数、同行人、出发月份、内容库信息），
 * 不调用模型、不编造。这样用户问「为什么要有这条」时能答得上来。
 */
@Injectable()
export class ChecklistService {
  private readonly logger = new Logger(ChecklistService.name);

  constructor(
    private readonly db: DbService,
    private readonly trips: TripRepository,
  ) {}

  /** 首次访问时生成；已有条目就直接返回，避免重复插入 */
  async ensureGenerated(tripId: number): Promise<void> {
    const { rows } = await this.db.query(
      `select count(*)::int as count from trip_checklist_item where trip_id = $1`,
      [tripId],
    );
    if ((rows[0] as { count: number }).count > 0) return;

    const { rows: tripRows } = await this.db.query(
      `select condition_snapshot, travelers, start_date, day_count, title
         from trip where id = $1`,
      [tripId],
    );
    if (tripRows.length === 0) return;
    const trip = tripRows[0] as {
      condition_snapshot: ConditionLike | null;
      travelers: { adults?: number; children?: number; elders?: number } | null;
      start_date: string | null;
      day_count: number;
      title: string;
    };

    const drafts = await this.buildDrafts(tripId, trip);
    if (drafts.length === 0) return;

    const values: unknown[] = [];
    const placeholders = drafts.map((draft, index) => {
      const base = index * 4;
      values.push(tripId, draft.category, draft.title, draft.note ?? null);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, ${index})`;
    });

    await this.db.query(
      `insert into trip_checklist_item (trip_id, category, title, note, sort_order)
       values ${placeholders.join(', ')}
       on conflict do nothing`,
      values,
    );

    this.logger.log(`已为行程 ${tripId} 生成 ${drafts.length} 条行前准备`);
  }

  private async buildDrafts(
    tripId: number,
    trip: {
      condition_snapshot: ConditionLike | null;
      travelers: { adults?: number; children?: number; elders?: number } | null;
      start_date: string | null;
      day_count: number;
      title: string;
    },
  ): Promise<Draft[]> {
    const condition = trip.condition_snapshot ?? {};
    const dayCount = trip.day_count ?? 1;
    // 城市以条件快照里的目的地为准
    const cities = condition.destinations ?? [];
    const cityCount = Math.max(1, cities.length);
    const children = trip.travelers?.children ?? condition.travelers?.children ?? 0;
    const elders = trip.travelers?.elders ?? condition.travelers?.elders ?? 0;
    const startDate = trip.start_date ?? condition.startDate ?? '';
    const month = startDate ? Number(startDate.slice(5, 7)) : 0;

    const drafts: Draft[] = [
      { category: 'doc', title: '身份证 / 有效证件', note: '住宿登记与景区购票都需要' },
      { category: 'booking', title: '确认酒店与门票订单', note: '出发前核对入住日期与人数' },
      { category: 'gear', title: '充电宝与数据线', note: '国内航班需随身携带、不可托运' },
      { category: 'gear', title: '常用药与创可贴' },
    ];

    if (cityCount > 1) {
      drafts.push({
        category: 'transport',
        title: `城际交通票（${cityCount} 城）`,
        note: `会途经 ${cities.join(' → ') || '多个城市'}，建议提前订票`,
      });
    }

    if (dayCount >= 3) {
      drafts.push({
        category: 'clothing',
        title: `按 ${dayCount} 天准备换洗衣物`,
        note: '行程较长，可在酒店使用洗衣服务',
      });
    }

    if (children > 0) {
      drafts.push(
        { category: 'doc', title: '儿童证件 / 户口本', note: '儿童入住与购票可能需要' },
        { category: 'gear', title: '儿童零食与饮用水', note: '排队与路上补充体力' },
      );
    }

    if (elders > 0) {
      drafts.push(
        { category: 'gear', title: '长辈日常用药', note: '按行程天数 +2 天备量' },
        { category: 'clothing', title: '舒适防滑的鞋', note: '景点多为步行，减少膝盖负担' },
      );
    }

    // 天气建议按出发月份给，避免写死「记得带伞」这种没信息量的话
    if (month >= 11 || month <= 2) {
      drafts.push({
        category: 'clothing',
        title: '保暖外套与围巾',
        note: '江南冬季湿冷，体感低于同温度北方',
      });
    } else if (month >= 6 && month <= 8) {
      drafts.push({
        category: 'clothing',
        title: '防晒与遮阳帽',
        note: '夏季日晒强，户外景点建议上午安排',
      });
    } else if (month >= 3 && month <= 5) {
      drafts.push({
        category: 'clothing',
        title: '薄外套与折叠伞',
        note: '春季多阵雨，早晚温差较大',
      });
    }

    // 内容库里标注了闭馆日的点位，说明需要提前预约
    const { rows: closedRows } = await this.db.query(
      `select count(*)::int as count
         from trip_node n
         join poi p on p.id = n.poi_id
        where n.trip_id = $1
          and p.open_hours like '%闭馆%'`,
      [tripId],
    );
    if ((closedRows[0] as { count: number }).count > 0) {
      drafts.push({
        category: 'booking',
        title: '博物馆 / 场馆预约',
        note: '行程内有标注「周一闭馆」的场馆，需提前在线预约',
      });
    }

    return drafts;
  }

  /** 读取清单；勾选人昵称一次查出来，避免 N+1 */
  async list(tripId: number): Promise<{
    items: Array<{
      id: number;
      category: ChecklistCategory;
      title: string;
      note: string | null;
      checked: boolean;
      checkedBy: string | null;
      checkedAt: string | null;
    }>;
  }> {
    await this.ensureGenerated(tripId);

    const { rows } = await this.db.query(
      `select c.id, c.category, c.title, c.note, c.checked_at, u.nickname as checked_by
         from trip_checklist_item c
         left join app_user u on u.id = c.checked_by
        where c.trip_id = $1
        order by c.sort_order asc, c.id asc`,
      [tripId],
    );

    return {
      items: (
        rows as Array<{
          id: number;
          category: ChecklistCategory;
          title: string;
          note: string | null;
          checked_at: Date | null;
          checked_by: string | null;
        }>
      ).map((row) => ({
        id: Number(row.id),
        category: row.category,
        title: row.title,
        note: row.note,
        checked: row.checked_at !== null,
        checkedBy: row.checked_by,
        checkedAt: row.checked_at ? row.checked_at.toISOString() : null,
      })),
    };
  }

  async setChecked(itemId: number, tripId: number, userId: number, checked: boolean): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update trip_checklist_item
          set checked_by = case when $3 then $4::bigint else null::bigint end,
              checked_at = case when $3 then now() else null::timestamptz end,
              updated_at = now()
        where id = $1 and trip_id = $2`,
      [itemId, tripId, checked, userId],
    );
    return (rowCount ?? 0) > 0;
  }
}
