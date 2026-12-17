import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const target = process.env.SENTRIVA_API || 'http://127.0.0.1:8000'
export default defineConfig(({mode}) => ({
  plugins: [react(), ...(mode === 'replay' ? [{name:'public-replay-entry',
    transformIndexHtml:{order:'pre' as const, handler:(html:string) => html.replace('/src/main.tsx','/src/replay.tsx')}
  }] : [])],
  build: mode === 'replay' ? {rollupOptions:{output:{entryFileNames:'assets/replay.js',
    assetFileNames: asset => asset.names.some(name => name.endsWith('.css')) ? 'assets/replay.css' : 'assets/[name]-[hash][extname]'}}} : undefined,
  server: { host: '127.0.0.1', proxy: { '/api': target, '/ws': { target, ws: true } } }
}))
