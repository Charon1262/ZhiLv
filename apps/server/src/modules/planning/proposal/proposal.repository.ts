import { Injectable, Logger } from '@nestjs/common';
import { DbService } from '../../../shared/db/db.module';
import type {
  ProposalAction,
  ProposalDetail,
  ProposalImpact,
  ProposalModelOutput,
} from '@zhilv/contracts';

interface ProposalRow {
  id: number;
  trip_id: number;
  initiator_id: number;
  instruction_text: string;
  changes: unknown;
  impact: ProposalImpact;
  status: ProposalDetail['status'];
  applied_at: Date | null;
  created_at: Date;
}

@Injectable()
export class ProposalRepository {
  private readonly logger = new Logger(ProposalRepository.name);

  constructor(private readonly db: DbService) {}

  async create(input: {
    tripId: number;
    initiatorId: number;
    instructionText: string;
    summary: string;
    changes: ProposalAction[];
    impact: ProposalImpact;
  }): Promise<number> {
    const { rows } = await this.db.query(
      `insert into trip_proposal (trip_id, initiator_id, instruction_text, changes, impact, status)
       values ($1, $2, $3, $4::jsonb, $5::jsonb, 'pending')
       returning id`,
      [
        input.tripId,
        input.initiatorId,
        input.instructionText,
        JSON.stringify(input.changes),
        JSON.stringify({ ...input.impact, summary: input.summary }),
      ],
    );
    return Number((rows[0] as { id: number }).id);
  }

  async findById(id: number): Promise<ProposalRow | null> {
    const { rows } = await this.db.query(
      `select id, trip_id, initiator_id, instruction_text, changes, impact, status, applied_at, created_at
         from trip_proposal where id = $1`,
      [id],
    );
    return (rows[0] as ProposalRow | undefined) ?? null;
  }

  /** 同一行程只保留一条待处理提案：新提案覆盖旧的，避免用户看到一堆过期卡片 */
  async expirePending(tripId: number): Promise<void> {
    await this.db.query(
      `update trip_proposal set status = 'expired' where trip_id = $1 and status = 'pending'`,
      [tripId],
    );
  }

  async markApplied(id: number): Promise<void> {
    await this.db.query(
      `update trip_proposal set status = 'applied', applied_at = now() where id = $1`,
      [id],
    );
  }

  async markRejected(id: number): Promise<void> {
    await this.db.query(
      `update trip_proposal set status = 'rejected' where id = $1 and status = 'pending'`,
      [id],
    );
  }

  async listPending(tripId: number): Promise<ProposalRow[]> {
    const { rows } = await this.db.query(
      `select id, trip_id, initiator_id, instruction_text, changes, impact, status, applied_at, created_at
         from trip_proposal
        where trip_id = $1 and status = 'pending'
        order by created_at desc limit 1`,
      [tripId],
    );
    return rows as ProposalRow[];
  }

  toDetail(row: ProposalRow, changes: Array<ProposalAction & { display: string }>): ProposalDetail {
    const impact = row.impact ?? ({} as ProposalImpact);
    const summary = (impact as ProposalImpact & { summary?: string }).summary ?? '';
    return {
      id: Number(row.id),
      tripId: Number(row.trip_id),
      instructionText: row.instruction_text,
      summary,
      changes,
      impact,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      appliedAt: row.applied_at ? row.applied_at.toISOString() : null,
    };
  }

  parseModelOutput(raw: unknown): ProposalModelOutput {
    return raw as ProposalModelOutput;
  }
}
