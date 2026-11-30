import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // 单元测试不连数据库和 Redis，跑得快、结果稳定
    reporters: 'default',
  },
});
