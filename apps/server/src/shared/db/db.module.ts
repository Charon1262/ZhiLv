import { Global, Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, types, type PoolClient, type QueryResult } from 'pg';

// bigint（int8, OID 20）默认返回字符串；本项目 id 在 2^53 内，转成 number 便于接口输出
types.setTypeParser(20, (value: string) => Number(value));
// date（OID 1082）保持 'YYYY-MM-DD' 字符串：转成 Date 会按本地时区解析，再 toISOString 会偏移一天
types.setTypeParser(1082, (value: string) => value);

/**
 * 数据库访问入口。
 * 说明：不创建物理外键（docs/rules/database-rules.md §4），
 * 关联完整性由服务层保证。
 */
@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DbService.name);
  readonly pool: Pool;

  constructor(config: ConfigService) {
    this.pool = new Pool({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  async onModuleInit(): Promise<void> {
    const { rows } = await this.pool.query<{ version: string }>('select version() as version');
    const version = rows[0]?.version?.split(',')[0] ?? 'unknown';
    this.logger.log(`PostgreSQL 已连接（${version}）`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  /** 返回原始 QueryResult；行类型由调用方断言（行对象是普通对象，不带索引签名） */
  query(text: string, params?: unknown[]) {
    return this.pool.query(text, params as never[]);
  }

  /** 事务：生成一次行程要写 trip / 段 / 天 / 节点，必须同成同败 */
  async withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await work(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('select 1');
      return true;
    } catch (error) {
      this.logger.warn(`数据库健康检查失败: ${(error as Error).message}`);
      return false;
    }
  }
}

@Global()
@Module({
  providers: [DbService],
  exports: [DbService],
})
export class DbModule {}
