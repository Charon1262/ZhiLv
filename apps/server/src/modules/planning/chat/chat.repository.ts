import { Injectable } from '@nestjs/common';
import type { ConditionDraft } from '@zhilv/contracts';
import { DbService } from '../../../shared/db/db.module';

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  at: string;
}

export interface ChatSessionRow {
  id: number;
  user_id: number;
  status: 'active' | 'confirmed' | 'abandoned';
  messages: ChatMessage[];
  parsed_condition: ConditionDraft;
  turn_count: number;
  created_at: Date;
  updated_at: Date;
}

@Injectable()
export class ChatRepository {
  constructor(private readonly db: DbService) {}

  async create(userId: number, messages: ChatMessage[], parsed: ConditionDraft): Promise<number> {
    const { rows } = await this.db.query(
      `insert into chat_session (user_id, messages, parsed_condition, turn_count, status)
       values ($1, $2::jsonb, $3::jsonb, $4, 'active')
       returning id`,
      [userId, JSON.stringify(messages), JSON.stringify(parsed), messages.filter((m) => m.role === 'user').length],
    );
    return Number((rows[0] as { id: number }).id);
  }

  async findById(sessionId: number, userId: number): Promise<ChatSessionRow | null> {
    const { rows } = await this.db.query(
      `select id, user_id, status, messages, parsed_condition, turn_count, created_at, updated_at
         from chat_session where id = $1 and user_id = $2`,
      [sessionId, userId],
    );
    return (rows[0] as ChatSessionRow | undefined) ?? null;
  }

  async save(sessionId: number, messages: ChatMessage[], parsed: ConditionDraft, turnCount: number): Promise<void> {
    await this.db.query(
      `update chat_session
          set messages = $2::jsonb, parsed_condition = $3::jsonb, turn_count = $4, updated_at = now()
        where id = $1`,
      [sessionId, JSON.stringify(messages), JSON.stringify(parsed), turnCount],
    );
  }

  async updateStatus(sessionId: number, status: 'confirmed' | 'abandoned'): Promise<void> {
    await this.db.query(`update chat_session set status = $2, updated_at = now() where id = $1`, [
      sessionId,
      status,
    ]);
  }
}
