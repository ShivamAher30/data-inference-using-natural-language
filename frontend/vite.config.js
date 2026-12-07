import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import process from 'node:process'

export default defineConfig(async ({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'TALK_TO_DATA_')
  const defaultBackend = 'http://127.0.0.1:8000'
  let backend = process.env.TALK_TO_DATA_BACKEND || env.TALK_TO_DATA_BACKEND || defaultBackend
  let workspaceScope = ''
  const preview = env.TALK_TO_DATA_PREVIEW_BACKEND
  if (command === 'serve' && preview && !process.env.TALK_TO_DATA_BACKEND && !env.TALK_TO_DATA_BACKEND) {
    try {
      const health = await fetch(new URL('/api/health', preview), { signal: AbortSignal.timeout(1500) })
      if (health.ok) {
        backend = preview
        workspaceScope = ':' + preview
      }
    } catch { /* A normal standalone launch uses the default API. */ }
  }
  return {
    plugins: [react()],
    define: { 'import.meta.env.VITE_WORKSPACE_SCOPE': JSON.stringify(workspaceScope) },
    server: {
      host: 'localhost',
      port: 5173,
      proxy: {
        '/api': {
          target: backend,
          changeOrigin: true,
        },
        '/files': {
          target: backend,
          changeOrigin: true,
        },
      },
    },
  }
})
