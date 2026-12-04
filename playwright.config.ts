import { readFileSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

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
    // Обычные сценарии не должны упираться в одноразовый диалог «Что нового».
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://127.0.0.1:1420',
          localStorage: [
            { name: 'rewind.lastSeenVersion.v1', value: pkg.version },
          ],
        },
      ],
    },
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
