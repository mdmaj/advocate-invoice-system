import { defineConfig } from 'vite'
import path from 'node:path'
import electron from 'vite-plugin-electron/simple'
import react from '@vitejs/plugin-react'

// Workspace source aliases. vite-plugin-electron builds main/preload with
// `configFile: false`, so the aliases must be repeated in each build config.
// Electron bundles the backend db/service modules into the main process; it
// does not run the backend HTTP server or open its own database connection.
const workspaceAlias = {
  '@advocatedesk/shared': path.resolve(__dirname, '../shared/src/index.ts'),
  '@advocatedesk/backend': path.resolve(__dirname, '../backend/src'),
}

// https://vitejs.dev/config/
export default defineConfig({
  resolve: {
    alias: workspaceAlias,
  },
  plugins: [
    react(),
    electron({
      main: {
        // Shortcut of `build.lib.entry`.
        entry: 'electron/main.ts',
        vite: {
          resolve: {
            alias: workspaceAlias,
          },
          build: {
            rollupOptions: {
              // sql.js is a UMD bundle that breaks when inlined into the ESM main bundle.
              // Keep it external so Node loads it as a CommonJS module at runtime.
              external: ['sql.js', 'sql.js/dist/sql-wasm-inline.js'],
            },
          },
        },
      },
      preload: {
        // Shortcut of `build.rollupOptions.input`.
        // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          resolve: {
            alias: workspaceAlias,
          },
          build: {
            rollupOptions: {
              output: {
                // Electron preloads run as CommonJS unless fully ESM-compatible; emit a .cjs file
                // so the "type": "module" package setting does not treat it as ESM.
                format: 'cjs',
                entryFileNames: 'preload.cjs',
              },
            },
          },
        },
      },
      // Ployfill the Electron and Node.js API for Renderer process.
      // If you want use Node.js in Renderer process, the `nodeIntegration` needs to be enabled in the Main process.
      // See 👉 https://github.com/electron-vite/vite-plugin-electron-renderer
      renderer: process.env.NODE_ENV === 'test'
        // https://github.com/electron-vite/vite-plugin-electron-renderer/issues/78#issuecomment-2053600808
        ? undefined
        : {},
    }),
  ],
})
