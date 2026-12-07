import { readFileSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

// Порты можно переопределить, чтобы параллельные worktree не занимали один
// dev-сервер и один share-сервис.
const port = Number(process.env.REWIND_E2E_PORT ?? 1420)
const sharePort = Number(process.env.REWIND_E2E_SHARE_PORT ?? 8088)
const baseURL = `http://127.0.0.1:${port}`
const shareURL = `http://127.0.0.1:${sharePort}`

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
    baseURL,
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
          origin: baseURL,
          localStorage: [
            { name: 'rewind.lastSeenVersion.v1', value: pkg.version },
          ],
        },
      ],
    },
  },
  webServer: [
    {
      command: `npm run dev -- --port ${port} --strictPort`,
      url: baseURL,
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        VITE_SHARE_BASE_URL: shareURL,
      },
    },
    {
      command: 'node e2e/start-share-server.mjs',
      url: `${shareURL}/healthz`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        SHARE_PORT: String(sharePort),
        SHARE_E2E_ORIGIN: baseURL,
      },
    },
  ],
})
