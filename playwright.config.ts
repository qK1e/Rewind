import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:1420',
    headless: true,
    channel: 'msedge',
    viewport: { width: 1400, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npm run dev',
      url: 'http://127.0.0.1:1420',
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        VITE_SHARE_BASE_URL: 'http://127.0.0.1:8088',
      },
    },
    {
      command: 'node e2e/start-share-server.mjs',
      url: 'http://127.0.0.1:8088/healthz',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
})
