import { mkdirSync, writeFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Phase 1 stub. The Frigate-shaped dev proxy (/api /ws /live /vod ...) arrives
// in Phase 2; this build only has to satisfy the Dockerfile contract:
//   npm run build  (= tsc && vite build --base=/BASE_PATH/)
//   mv dist/BASE_PATH/monacoeditorwork/* dist/assets/
//   rm -rf dist/BASE_PATH
// Upstream gets that directory from vite-plugin-monaco-editor; we have no
// monaco, so emit a placeholder worker file at the same path instead.
const monacoPlaceholder = (): Plugin => ({
  name: 'monacoeditorwork-placeholder',
  apply: 'build',
  closeBundle() {
    const dir = 'dist/BASE_PATH/monacoeditorwork'
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/placeholder.js`, '// stoic-netra-edge-nvr: no monaco workers\n')
  },
})

export default defineConfig({
  plugins: [react(), monacoPlaceholder()],
})
