#!/usr/bin/env node
/**
 * 数据库迁移执行器。
 *
 * 用法：
 *   node scripts/migrate.mjs             执行所有未应用的迁移
 *   node scripts/migrate.mjs --status    查看已应用 / 待应用的版本
 *   node scripts/migrate.mjs --baseline  把现有迁移全部标记为已应用（不执行），
 *                                        仅用于「库结构已存在但还没有迁移记录」的老库
 *
 * 约定：
 *   - 迁移文件放在 scripts/sql/migrations/，命名 `NNNN_描述.sql`
 *   - 按文件名排序执行，每个文件一个事务，失败即回滚并中止
 *   - 执行记录写入 schema_migrations，已记录的版本永不重复执行
 *   - 迁移只负责「结构」，种子数据仍用 seed-*.sql，不进迁移序列
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url)); // apps/server/scripts
const serverRoot = resolve(here, '..'); // apps/server
const repoRoot = resolve(serverRoot, '..', '..');
const migrationsDir = join(repoRoot, 'scripts', 'sql', 'migrations');

const args = new Set(process.argv.slice(2));
const isStatus = args.has('--status');
const isBaseline = args.has('--baseline');

/** 从 apps/server/.env 读取，避免额外依赖 dotenv */
function readDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = join(serverRoot, '.env');
  if (!existsSync(envFile)) {
    throw new Error(`缺少 DATABASE_URL，且找不到 ${envFile}`);
  }
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    if (trimmed.slice(0, eq).trim() === 'DATABASE_URL') {
      return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  throw new Error(`${envFile} 中没有 DATABASE_URL`);
}

function listMigrationFiles() {
  if (!existsSync(migrationsDir)) {
    throw new Error(`迁移目录不存在：${migrationsDir}`);
  }
  return readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
}

/** 版本号取文件名前缀，如 0001_baseline.sql → 0001 */
function versionOf(file) {
  return file.slice(0, 4);
}

async function main() {
  const pool = new pg.Pool({ connectionString: readDatabaseUrl() });
  const client = await pool.connect();
  try {
    await client.query(`
      create table if not exists schema_migrations (
        version    varchar(16) primary key,
        name       varchar(128) not null,
        applied_at timestamptz not null default now()
      )
    `);

    const files = listMigrationFiles();
    const { rows } = await client.query('select version from schema_migrations');
    const applied = new Set(rows.map((row) => row.version));

    // 库里有业务表但没有任何迁移记录：要么是老库，要么初始化没走迁移
    if (applied.size === 0) {
      const { rows: tableRows } = await client.query(
        `select count(*)::int as count from information_schema.tables
          where table_schema = 'public' and table_name not in ('schema_migrations')`,
      );
      if (tableRows[0].count > 0 && !isBaseline && !isStatus) {
        throw new Error(
          `数据库里已有 ${tableRows[0].count} 张表，但没有迁移记录。\n` +
            `如果是既有环境，先执行一次基线对齐：\n` +
            `  node scripts/migrate.mjs --baseline\n` +
            `之后再用正常方式执行后续迁移。`,
        );
      }
    }

    const pending = files.filter((file) => !applied.has(versionOf(file)));

    if (isStatus) {
      console.log(`迁移目录：${migrationsDir}\n`);
      for (const file of files) {
        const ok = applied.has(versionOf(file));
        console.log(`  ${ok ? '已应用' : '待应用'}  ${file}`);
      }
      console.log(`\n共 ${files.length} 个文件，待应用 ${pending.length} 个`);
      return;
    }

    if (isBaseline) {
      if (applied.size > 0) {
        console.log('已有迁移记录，无需基线对齐。');
        return;
      }
      for (const file of files) {
        await client.query(
          'insert into schema_migrations (version, name) values ($1, $2)',
          [versionOf(file), file],
        );
      }
      console.log(`基线对齐完成：已将 ${files.length} 个迁移标记为已应用（未执行 SQL）。`);
      console.log('后续结构变更请新增 0003_xxx.sql 这类文件，然后用 db:migrate 执行。');
      return;
    }

    if (pending.length === 0) {
      console.log(`没有待执行的迁移（已应用 ${applied.size} 个）。`);
      return;
    }

    for (const file of pending) {
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      process.stdout.write(`执行 ${file} ... `);
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query(
          'insert into schema_migrations (version, name) values ($1, $2)',
          [versionOf(file), file],
        );
        await client.query('commit');
        console.log('完成');
      } catch (error) {
        await client.query('rollback');
        console.log('失败');
        throw new Error(`${file} 执行失败：${error.message}`);
      }
    }
    console.log(`\n已完成 ${pending.length} 个迁移。`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`\n迁移中止：${error.message}`);
  process.exit(1);
});
