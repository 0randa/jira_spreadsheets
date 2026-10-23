import { defineConfig } from '@playwright/test'

const production = process.env.PLAYWRIGHT_PRODUCTION === 'true'

export default defineConfig({
  testDir: './browser-tests',
  outputDir: './.cache/playwright',
  workers: 1,
  timeout: 90_000,
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1280, height: 850 },
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: production
      ? 'vite build --config browser-tests/vite.config.ts && vite preview --config browser-tests/vite.config.ts --host 127.0.0.1 --port 5174 --strictPort'
      : 'vite --config browser-tests/vite.config.ts',
    url: 'http://127.0.0.1:5174/browser-tests/',
    reuseExistingServer: false,
  },
})
