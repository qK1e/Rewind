import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    chunkSizeWarningLimit: 1600,
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || '127.0.0.1',
    hmr: host
      ? { protocol: 'ws', host, port: 1421 }
      : undefined,
    proxy: {
      '/api': {
        target: process.env.VITE_SHARE_DEV_PROXY || 'http://127.0.0.1:8088',
        changeOrigin: false,
      },
    },
    watch: {
      ignored: ['**/src-tauri/**', '**/openspec/**', '**/test-results/**'],
    },
  },
})
