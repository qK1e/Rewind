import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ShareConfig } from '../src/config.js'
import type { RequestLogEntry } from '../src/logger.js'
import { createShareServer, type ShareServer } from '../src/server.js'

export function testConfig(dataDir: string, staticDir: string, overrides: Partial<ShareConfig> = {}): ShareConfig {
  return {
    host: '127.0.0.1',
    port: 0,
    publicUrl: 'http://share.test',
    dataDir,
    staticDir,
    allowedOrigins: ['tauri://localhost', 'http://localhost:1420'],
    maxBytes: 1024 * 1024,
    defaultTtlDays: 7,
    rateLimit: 100,
    rateWindowMs: 600_000,
    commentRateLimit: 100,
    maxCommentLength: 2000,
    maxCommentsPerShare: 500,
    trustProxy: false,
    ...overrides,
  }
}

export interface TestApp {
  baseUrl: string
  app: ShareServer
  logs: RequestLogEntry[]
  stop: () => Promise<void>
}

export async function startTestServer(
  overrides: Partial<ShareConfig> = {},
  options: { now?: () => number; staticDir?: string } = {},
): Promise<TestApp> {
  const root = await mkdtemp(path.join(tmpdir(), 'rewind-share-test-'))
  const dataDir = path.join(root, 'data')
  const staticDir = options.staticDir ?? path.join(root, 'static')
  if (!options.staticDir) await mkdir(staticDir, { recursive: true })

  const logs: RequestLogEntry[] = []
  const app = await createShareServer(testConfig(dataDir, staticDir, overrides), {
    now: options.now,
    logger: (entry) => logs.push(entry),
    sweepIntervalMs: 0,
  })

  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const address = app.server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    app,
    logs,
    stop: async () => {
      await app.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}

export async function makeStaticFixture(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'rewind-share-static-'))
  await mkdir(path.join(dir, 'assets'), { recursive: true })
  await writeFile(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>')
  await writeFile(path.join(dir, 'assets', 'app.js'), 'console.log("rewind")')
  return dir
}

export const DEMO_SESSION = {
  version: 1,
  id: 'demo-private',
  source: 'codex',
  title: 'Demo session',
  events: [
    { kind: 'user_message', id: 'e1', ts: 1_000, text: 'SECRET-MARKER в сообщении' },
  ],
}
