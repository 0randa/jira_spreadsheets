import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import application from '../vite.config.ts'

export default mergeConfig(application, defineConfig({
  resolve: {
    alias: { '@forge/bridge': fileURLToPath(new URL('./forge.ts', import.meta.url)) },
  },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  build: {
    outDir: '.cache/browser-build',
    rollupOptions: { input: fileURLToPath(new URL('./index.html', import.meta.url)) },
  },
}))
