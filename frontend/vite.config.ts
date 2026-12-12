import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 构建产物直接输出到 wwwroot，由 ASP.NET Core 托管。
export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5180',
    },
  },
  build: {
    outDir: '../wwwroot',
    emptyOutDir: true,
  },
})
