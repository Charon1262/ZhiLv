import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  // 容器部署时挂在 /admin/ 子路径下（由 nginx 统一入口），dev 保持根路径
  base: process.env.ADMIN_BASE ?? '/',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  server: {
    // 与 C 端一致：显式绑 IPv4 回环，避免 127.0.0.1 访问被拒
    host: '127.0.0.1',
    port: 5174,
    proxy: {
      // 后台接口统一在 /api/admin/v1/**，与 C 端同一后端
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
