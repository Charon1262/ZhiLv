import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { RedisService } from '../cache/redis.module';
import type { AdminIdentity } from '@zhilv/contracts';

const ADMIN_SESSION_PREFIX = 'zhilv:asess:';
const ADMIN_INDEX_PREFIX = 'zhilv:ausess:';

/**
 * 后台会话：与 C 端完全独立（不同前缀、不同 TTL），
 * 避免运营账号的 token 被拿去调 C 端接口，反之亦然。
 */
@Injectable()
export class AdminSessionService {
  private readonly ttlSeconds: number;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    // 后台会话短一些：8 小时
    this.ttlSeconds = config.get<number>('ADMIN_SESSION_TTL_SECONDS') ?? 28_800;
  }

  private static key(token: string): string {
    return `${ADMIN_SESSION_PREFIX}${token}`;
  }

  private static indexKey(adminId: number): string {
    return `${ADMIN_INDEX_PREFIX}${adminId}`;
  }

  async create(identity: AdminIdentity): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('hex');
    await this.redis.client.set(AdminSessionService.key(token), JSON.stringify(identity), 'EX', this.ttlSeconds);
    const indexKey = AdminSessionService.indexKey(identity.id);
    await this.redis.client.sadd(indexKey, token);
    await this.redis.client.expire(indexKey, this.ttlSeconds);
    return { token, expiresAt: new Date(Date.now() + this.ttlSeconds * 1000) };
  }

  async get(token: string): Promise<AdminIdentity | null> {
    const raw = await this.redis.client.get(AdminSessionService.key(token));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AdminIdentity;
    } catch {
      return null;
    }
  }

  async destroy(token: string): Promise<void> {
    const session = await this.get(token);
    await this.redis.client.del(AdminSessionService.key(token));
    if (session) {
      await this.redis.client.srem(AdminSessionService.indexKey(session.id), token);
    }
  }

  /** 权限变更、账号停用时踢下线 */
  async destroyAllForAdmin(adminId: number): Promise<void> {
    const indexKey = AdminSessionService.indexKey(adminId);
    const tokens = await this.redis.client.smembers(indexKey);
    for (const token of tokens) {
      await this.redis.client.del(AdminSessionService.key(token));
    }
    await this.redis.client.del(indexKey);
  }

  get sessionTtlSeconds(): number {
    return this.ttlSeconds;
  }
}
