/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local Frigate runs on :15000 (host :5000 is taken by macOS AirPlay).
const target = process.env.PROXY_TARGET || 'http://localhost:15000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target, changeOrigin: true },
      '/vod': { target, changeOrigin: true },
      '/clips': { target, changeOrigin: true },
      '/recordings': { target, changeOrigin: true },
      '/exports': { target, changeOrigin: true },
      '/live': { target, changeOrigin: true, ws: true },
      '/ws': { target, changeOrigin: true, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
})
