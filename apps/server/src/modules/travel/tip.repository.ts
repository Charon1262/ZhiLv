import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type { TipCard } from '@zhilv/contracts';

@Injectable()
export class TipRepository {
  constructor(private readonly db: DbService) {}

  async listOnlineTips(limit: number): Promise<TipCard[]> {
    const { rows } = await this.db.query(
      `select id, title, content, image_url
         from tip where status = 'online' order by id asc limit $1`,
      [limit],
    );
    return this.toCards(rows);
  }

  /** 城市贴士：挂在目的地上的 */
  async listByDestination(destinationId: number, limit: number): Promise<TipCard[]> {
    const { rows } = await this.db.query(
      `select distinct t.id, t.title, t.content, t.image_url
         from tip t
         join tip_target tt on tt.tip_id = t.id
        where t.status = 'online'
          and tt.target_type = 'destination'
          and tt.target_id = $1
        order by t.id asc limit $2`,
      [destinationId, limit],
    );
    return this.toCards(rows);
  }

  /**
   * 行程内贴士：命中行程城市或行程内点位的都算，
   * 且排除「本次行程今天已关闭」的（FR-TIP-03 仅本人、当天不重复）。
   */
  async listForTrip(tripId: number, userId: number, limit: number): Promise<TipCard[]> {
    const { rows } = await this.db.query(
      `select distinct t.id, t.title, t.content, t.image_url
         from tip t
         join tip_target tt on tt.tip_id = t.id
        where t.status = 'online'
          and (
            (tt.target_type = 'destination' and tt.target_id in (
               select d.id from destination d
                 join trip_day td on td.city_label = d.name
                where td.trip_id = $1
            ))
            or
            (tt.target_type = 'poi' and tt.target_id in (
               select n.poi_id from trip_node n
                where n.trip_id = $1 and n.poi_id is not null
            ))
          )
          and not exists (
            select 1 from tip_dismissal x
             where x.user_id = $2 and x.trip_id = $1 and x.tip_id = t.id
               and x.dismissed_date = current_date
          )
        order by t.id asc limit $3`,
      [tripId, userId, limit],
    );
    return this.toCards(rows);
  }

  async dismiss(userId: number, tripId: number, tipId: number): Promise<void> {
    await this.db.query(
      `insert into tip_dismissal (user_id, trip_id, tip_id, dismissed_date)
       values ($1, $2, $3, current_date)
       on conflict (user_id, trip_id, tip_id, dismissed_date) do nothing`,
      [userId, tripId, tipId],
    );
  }

  private toCards(rows: unknown[]): TipCard[] {
    return (rows as Array<{ id: number; title: string; content: string; image_url: string | null }>).map(
      (row) => ({
        id: Number(row.id),
        title: row.title,
        content: row.content,
        imageUrl: row.image_url,
      }),
    );
  }
}