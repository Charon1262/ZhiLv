import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  server: {
    // 显式绑 IPv4 回环：默认只监听 ::1 时，访问 http://127.0.0.1:5173 会被拒（连接被重置）
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      // 开发期直连本机 api，避免额外配置 CORS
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
