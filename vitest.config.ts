// Node and Vitest: resolve frontend aliases from this configuration's location
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./frontend/src', import.meta.url)),
    },
  },
  test: {
    coverage: {
      provider: 'v8'
    },
  },
})
