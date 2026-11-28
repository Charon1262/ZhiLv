import { Injectable } from '@nestjs/common';
import { DbService } from '../../shared/db/db.module';
import type { ExportRecord } from '@zhilv/contracts';

export interface ExportRow {
  id: number;
  trip_id: number;
  user_id: number;
  file_path: string;
  file_size: number | null;
  created_at: Date;
}

@Injectable()
export class ExportRepository {
  constructor(private readonly db: DbService) {}

  async create(input: {
    tripId: number;
    userId: number;
    filePath: string;
    fileSize: number;
  }): Promise<ExportRow> {
    const { rows } = await this.db.query(
      `insert into export_record (trip_id, user_id, file_path, file_size)
       values ($1, $2, $3, $4)
       returning id, trip_id, user_id, file_path, file_size, created_at`,
      [input.tripId, input.userId, input.filePath, input.fileSize],
    );
    return rows[0] as ExportRow;
  }

  /** 只返回本人记录（API-03：成员看不到别人的导出） */
  async listByTrip(tripId: number, userId: number): Promise<ExportRow[]> {
    const { rows } = await this.db.query(
      `select id, trip_id, user_id, file_path, file_size, created_at
         from export_record
        where trip_id = $1 and user_id = $2
        order by created_at desc, id desc
        limit 20`,
      [tripId, userId],
    );
    return rows as ExportRow[];
  }

  async findById(exportId: number): Promise<ExportRow | null> {
    const { rows } = await this.db.query(
      `select id, trip_id, user_id, file_path, file_size, created_at
         from export_record where id = $1`,
      [exportId],
    );
    return (rows[0] as ExportRow | undefined) ?? null;
  }
}