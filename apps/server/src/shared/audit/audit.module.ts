import { Global, Injectable, Module } from '@nestjs/common';
import { DbService } from '../db/db.module';
import type { TracedRequest } from '../common/trace.middleware';

/**
 * 操作日志（BR-19）：只记录后台操作与越权尝试，不承载业务变更。
 * 各域写日志统一走这里，避免每处自己拼 SQL。
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  async record(input: {
    actorId: number;
    actorType: 'admin' | 'user' | 'system';
    action: string;
    targetType?: string;
    targetId?: number;
    detail?: Record<string, unknown>;
    result?: 'success' | 'fail';
    ip?: string;
  }): Promise<void> {
    await this.db.query(
      `insert into audit_log (actor_id, actor_type, action, target_type, target_id, detail, result, ip)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [
        input.actorId,
        input.actorType,
        input.action,
        input.targetType ?? null,
        input.targetId ?? null,
        JSON.stringify(input.detail ?? {}),
        input.result ?? 'success',
        input.ip ?? null,
      ],
    );
  }

  /** 从请求里取 IP，避免每个控制器重复写 */
  static ipOf(request: TracedRequest): string | undefined {
    return request.ip;
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
