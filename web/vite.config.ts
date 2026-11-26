import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Dev: navegador só fala com 127.0.0.1:5173; /api vai ao adaptador em loopback.
// Produção local: `npm run build` e o FastAPI serve web/dist no mesmo origin.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false },
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
})
