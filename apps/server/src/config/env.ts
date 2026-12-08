import { z } from 'zod';

/**
 * 环境变量校验：启动即失败，避免带着错误配置跑起来。
 * 与 02.整体架构设计.md ADR-10（启动时校验配置）一致。
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL 不能为空'),
  REDIS_URL: z.string().min(1, 'REDIS_URL 不能为空'),

  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  /** 手机号加密（AES-256-GCM）与 HMAC 索引（ADR-12），64 位十六进制 = 32 字节 */
  PHONE_ENC_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'PHONE_ENC_KEY 必须是 64 位十六进制（32 字节）'),
  PHONE_HMAC_KEY: z.string().min(16, 'PHONE_HMAC_KEY 至少 16 个字符'),

  /** 登录验证码：资质到位前固定测试码（ADR-13 / TQ-11） */
  AUTH_TEST_CODE_MODE: z.coerce.boolean().default(true),
  AUTH_TEST_CODE: z.string().regex(/^\d{6}$/).default('123456'),
  AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),
  AUTH_CODE_RATE_LIMIT: z.coerce.number().int().positive().default(5),
  AUTH_CODE_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),

  /** 协议版本：版本变化时要求用户重新确认（FR-USER-04） */
  AUTH_AGREEMENT_VERSION: z.string().default('2026-11'),
  AUTH_AGREEMENT_EFFECTIVE_AT: z.string().default('2026-11-01'),

  /** 对象存储（开发期 MinIO），缺省时相关能力不可用但不阻塞启动 */
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('zhilv'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.coerce.boolean().default(true),


  /** DeepSeek 大模型；未配置时 AI 相关接口返回明确错误 */
  DEEPSEEK_API_KEY: z.string().optional().default(''),
  DEEPSEEK_BASE_URL: z.string().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().default('deepseek-chat'),

  /** 高德开放平台 Key；留空时交通耗时用本地直线距离估算 */
  AMAP_KEY: z.string().optional().default(''),

  /**
   * 点位图片实时展示（设计 08 §5）：图片不落库不缓存，因此这里的开关、限速与超时
   * 是唯一的配额控制手段，配额吃紧时可整体关闭而不必发版。
   * 用字符串而不是 z.coerce.boolean()：后者把字符串 "false" 判成 true。
   */
  AMAP_PHOTO_ENABLED: z.string().default('true'),
  AMAP_PHOTO_QPS: z.string().default('3'),
  AMAP_PHOTO_TIMEOUT_MS: z.string().default('1200'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join(' | ');
    throw new Error(`环境变量校验失败 -> ${detail}`);
  }

  // 生产环境绝不允许固定测试码，否则任何人都能登录任意手机号
  if (parsed.data.NODE_ENV === 'production' && parsed.data.AUTH_TEST_CODE_MODE) {
    throw new Error('生产环境禁止启用 AUTH_TEST_CODE_MODE，请接入真实短信服务');
  }

  return parsed.data;
}

export function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
