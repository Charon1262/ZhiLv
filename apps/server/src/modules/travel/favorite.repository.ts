import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type { FavoriteItem } from '@zhilv/contracts';

@Injectable()
export class FavoriteRepository {
  constructor(private readonly db: DbService) {}

  async exists(userId: number, targetType: string, targetId: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `select 1 from favorite where user_id = $1 and target_type = $2 and target_id = $3 limit 1`,
      [userId, targetType, targetId],
    );
    return rows.length > 0;
  }

  async list(userId: number): Promise<FavoriteItem[]> {
    const { rows } = await this.db.query(
      `select f.id, f.target_type, f.target_id, f.note, f.category, f.created_at,
              case when f.target_type = 'poi' then p.name else t.title end as title,
              case when f.target_type = 'poi' then d.name else t.start_date::text end as subtitle,
              case when f.target_type = 'poi' then p.cover_url else null end as cover_url,
              case when f.target_type = 'poi' then p.poi_type else null end as poi_type
         from favorite f
         left join poi p on f.target_type = 'poi' and p.id = f.target_id
         left join destination d on d.id = p.destination_id
         left join trip t on f.target_type = 'trip' and t.id = f.target_id
        where f.user_id = $1
        order by f.created_at desc, f.id desc`,
      [userId],
    );

    return (rows as Array<{
      id: number;
      target_type: 'poi' | 'trip';
      target_id: number;
      note: string | null;
      category: string | null;
      created_at: Date;
      title: string | null;
      subtitle: string | null;
      cover_url: string | null;
      poi_type: string | null;
    }>).map((row) => ({
      id: Number(row.id),
      targetType: row.target_type,
      targetId: Number(row.target_id),
      note: row.note,
      category: row.category,
      createdAt: row.created_at.toISOString(),
      title: row.title ?? '内容已下架',
      subtitle: row.subtitle,
      coverUrl: row.cover_url,
      poiType: row.poi_type,
    }));
  }

  async add(input: {
    userId: number;
    targetType: string;
    targetId: number;
    note?: string;
    category?: string;
  }): Promise<number> {
    const { rows } = await this.db.query(
      `insert into favorite (user_id, target_type, target_id, note, category)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id, target_type, target_id)
       do update set note = excluded.note, category = excluded.category
       returning id`,
      [input.userId, input.targetType, input.targetId, input.note ?? null, input.category ?? null],
    );
    return Number((rows[0] as { id: number }).id);
  }

  /** 收藏目标是否存在且可见 */
  async targetVisible(targetType: string, targetId: number, userId: number): Promise<boolean> {
    if (targetType === 'poi') {
      const { rows } = await this.db.query(
        `select 1 from poi where id = $1 and status = 'visible' limit 1`,
        [targetId],
      );
      return rows.length > 0;
    }

    const { rows } = await this.db.query(
      `select 1 from trip t
        where t.id = $1 and t.status <> 'deleted'
          and (t.owner_id = $2 or exists (
                select 1 from trip_member m where m.trip_id = t.id and m.user_id = $2 and m.removed_at is null))
        limit 1`,
      [targetId, userId],
    );
    return rows.length > 0;
  }

  async update(
    favoriteId: number,
    userId: number,
    patch: { note?: string | null; category?: string | null },
  ): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `update favorite
          set note = case when $3::boolean then $4 else note end,
              category = case when $5::boolean then $6 else category end
        where id = $1 and user_id = $2`,
      [
        favoriteId,
        userId,
        patch.note !== undefined,
        patch.note ?? null,
        patch.category !== undefined,
        patch.category ?? null,
      ],
    );
    return (rowCount ?? 0) > 0;
  }

  async remove(favoriteId: number, userId: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `delete from favorite where id = $1 and user_id = $2`,
      [favoriteId, userId],
    );
    return (rowCount ?? 0) > 0;
  }
}
