import { defineConfig } from 'vite'
import path from 'node:path'
import react from '@vitejs/plugin-react'

// Browser-only production build configuration used by `npm run build:web`
// (including the static Vercel deployment). Electron development and desktop
// packaging continue to use vite.config.ts, which adds vite-plugin-electron
// and compiles the main/preload bundles.
const workspaceAlias = {
  '@advocatedesk/shared': path.resolve(__dirname, '../shared/src/index.ts'),
  '@advocatedesk/backend': path.resolve(__dirname, '../backend/src'),
}

// https://vitejs.dev/config/
export default defineConfig({
  resolve: {
    alias: workspaceAlias,
  },
  plugins: [react()],
})
