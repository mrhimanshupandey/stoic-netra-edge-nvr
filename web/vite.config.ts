/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local Frigate runs on :15000 (host :5000 is taken by macOS AirPlay).
const target = process.env.PROXY_TARGET || 'http://localhost:15000'
// S3 demo: netra-index + netra-gate locally (see S3-DEMO.md). Remote-mode
// fetches use same-origin paths (/index/..., /s/<site>/...) so they work
// through this proxy AND behind Caddy on app.stoicdnc.in unchanged.
const indexTarget = process.env.INDEX_TARGET || 'http://127.0.0.1:8010'
const gateTarget = process.env.GATE_TARGET || 'http://127.0.0.1:8020'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // local mode → box (Frigate)
      '/api': { target, changeOrigin: true },
      '/vod': { target, changeOrigin: true },
      '/clips': { target, changeOrigin: true },
      '/recordings': { target, changeOrigin: true },
      '/exports': { target, changeOrigin: true },
      '/live': { target, changeOrigin: true, ws: true },
      '/ws': { target, changeOrigin: true, ws: true },
      // remote mode → index (strip /index prefix) and gate (keep /s/<site>/...)
      // NOTE: '/s' must be a regex anchored to /s/<site>/ so Vite's own
      // /src/* module requests are NOT proxied to the gate (plain '/s'
      // prefix also matches '/src/...' and returns gate 404 JSON).
      '/index': { target: indexTarget, changeOrigin: true, ws: true, rewrite: (p) => p.replace(/^\/index/, '') },
      '^/s/[^/]+/': { target: gateTarget, changeOrigin: true, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
})
