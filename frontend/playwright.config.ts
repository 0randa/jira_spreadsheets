import { defineConfig } from '@playwright/test'

const production = process.env.PLAYWRIGHT_PRODUCTION === 'true'
// set PLAYWRIGHT_PORT to run two suites side by side, e.g. from two worktrees
const port = Number(process.env.PLAYWRIGHT_PORT ?? 5174)
const baseURL = `http://127.0.0.1:${port}`
// each port gets its own results folder so parallel runs don't overwrite each other
let outputDir = './.cache/playwright'
if (port !== 5174) outputDir = `./.cache/playwright-${port}`

export default defineConfig({
  testDir: './browser-tests',
  outputDir,
  workers: 1,
  timeout: 90_000,
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1280, height: 850 },
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: production
      ? `vite build --config browser-tests/vite.config.ts && vite preview --config browser-tests/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`
      : `vite --config browser-tests/vite.config.ts --port ${port}`,
    url: `${baseURL}/browser-tests/`,
    reuseExistingServer: false,
  },
})
