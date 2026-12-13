import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createBigDemoSession } from '../src/core/demo/bigDemoSession'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { buildSharePayload } from '../src/core/share/payload'

const SHARE_ORIGIN =
  process.env.REWIND_E2E_SHARE_ORIGIN ??
  `http://127.0.0.1:${process.env.REWIND_E2E_SHARE_PORT ?? 8088}`
const DEMO_TITLE = 'Demo: add configurable step'

const replay = buildReplay(createDemoSession())
const firstWrite = replay.steps.find(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)
if (!firstWrite) throw new Error('demo session is missing the Counter write step')
const coverageCreate = replay.steps.find((step) => step.event.id === 'demo-6')
if (!coverageCreate) throw new Error('demo session is missing the coverage step')

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function publishViaApi(session: ReturnType<typeof createDemoSession>) {
  const response = await fetch(`${SHARE_ORIGIN}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: buildSharePayload(session), ttlDays: 7 }),
  })
  if (!response.ok) throw new Error(`publish failed: ${response.status}`)
  return (await response.json()) as {
    id: string
    url: string
    expiresAt: string
    deleteToken: string
  }
}

test('publishes from the UI and opens the session read-only in a new context', async ({
  page,
  browser,
}) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText(DEMO_TITLE, {
    timeout: 20_000,
  })
  await expect(page.getByTestId('loading-badge')).toHaveCount(0)

  await page.getByTestId('share-session').click()
  await expect(page.getByTestId('share-dialog')).toBeVisible()

  const baseUrl = page.getByTestId('share-base-url')
  if ((await baseUrl.inputValue()) !== SHARE_ORIGIN) {
    await baseUrl.fill(SHARE_ORIGIN)
    await baseUrl.blur()
  }
  await expect(page.getByTestId('share-config-status')).toContainText('Сервер доступен')

  await page.getByTestId('share-confirm').check()
  await page.getByTestId('share-publish').click()
  await expect(page.getByTestId('share-link')).toBeVisible({ timeout: 30_000 })

  const shareUrl = await page.getByTestId('share-link').inputValue()
  expect(shareUrl).toMatch(
    new RegExp(`^${SHARE_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/s\\/[A-Za-z0-9_-]{22}$`),
  )

  const viewerContext = await browser.newContext()
  const viewer = await viewerContext.newPage()
  try {
    await viewer.goto(shareUrl)
    await expect(viewer.getByTestId('session-title')).toContainText(DEMO_TITLE, {
      timeout: 30_000,
    })
    await expect(viewer.getByTestId('share-viewer-expiry')).toBeVisible()

    // Режим только для чтения: нет desktop-действий.
    await expect(viewer.getByTestId('share-session')).toHaveCount(0)
    await expect(viewer.getByTestId('share-dialog')).toHaveCount(0)
    await expect(viewer.getByTestId('share-publish')).toHaveCount(0)
    await expect(viewer.locator('.session-share')).toHaveCount(0)
    await expect(viewer.getByTestId('export-session')).toHaveCount(0)
    await expect(viewer.getByTestId('live-toggle')).toHaveCount(0)
    await expect(viewer.locator('.session-picker')).toHaveCount(0)
    await expect(viewer.locator('.session-heading-favorite')).toHaveCount(0)
    await expect(viewer.locator('.update-banner')).toHaveCount(0)
    expect(await viewer.evaluate(() => window.localStorage.length)).toBe(0)

    // Паритет плеера: play/pause, шаги, скорости, режим правок.
    await expect(viewer.getByTestId('play-toggle')).toHaveText('▶')
    await viewer.getByTestId('play-toggle').click()
    await expect(viewer.getByTestId('play-toggle')).toHaveText('❚❚')
    await viewer.waitForTimeout(300)
    await viewer.getByTestId('play-toggle').click()
    await expect(viewer.getByTestId('play-toggle')).toHaveText('▶')

    await viewer.getByTestId('speed-8').click()
    await expect(viewer.getByTestId('speed-8')).toHaveClass(/is-active/)

    const beforeStep = await viewer.getByTestId('step-position').textContent()
    await viewer.getByTestId('step-next').click()
    await expect(viewer.getByTestId('step-position')).not.toHaveText(beforeStep ?? '')

    await viewer.getByTestId('focus-edits').click()
    await expect(viewer.getByTestId('focus-edits')).toHaveClass(/is-active/)
    await viewer.getByTestId('focus-edits').click()

    // Файлы, diff и терминал обновляются так же, как в desktop.
    await seek(viewer, firstWrite.startMs)
    await expect(viewer.getByTestId('code-path')).toHaveText('src/Counter.tsx')
    await viewer.getByTestId('view-diff').click()
    await expect(viewer.locator('.diff-view')).toBeVisible()
    await expect(viewer.locator('.diff-line.add').first()).toBeVisible()

    await seek(viewer, coverageCreate.startMs)
    await expect(viewer.locator('.xterm-rows')).toContainText('Test Files  1 passed (1)', {
      timeout: 15_000,
    })
  } finally {
    await viewerContext.close()
  }
})

test('shows a separate screen for a revoked link', async ({ page }) => {
  const created = await publishViaApi(createDemoSession())
  const revoke = await fetch(`${SHARE_ORIGIN}/api/shares/${created.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${created.deleteToken}` },
  })
  expect(revoke.status).toBe(204)

  await page.goto(created.url)
  await expect(page.getByTestId('share-viewer-not-found')).toContainText('Ссылка не найдена')
  await expect(page.getByTestId('share-session')).toHaveCount(0)
  await expect(page.getByTestId('share-dialog')).toHaveCount(0)
  await expect(page.getByTestId('share-publish')).toHaveCount(0)
})

test('shows a separate screen for an expired link', async ({ page }) => {
  const dataDir = path.join(process.cwd(), '.e2e-share-data')
  const storageUrl = pathToFileURL(path.join(process.cwd(), 'share', 'dist', 'storage.js')).href
  const idsUrl = pathToFileURL(path.join(process.cwd(), 'share', 'dist', 'ids.js')).href
  const { ShareStore } = (await import(storageUrl)) as typeof import('../share/src/storage')
  const { generateShareId, generateDeleteToken, hashDeleteToken } = (await import(
    idsUrl
  )) as typeof import('../share/src/ids')

  const store = new ShareStore(dataDir)
  const id = generateShareId()
  await store.save(JSON.stringify(buildSharePayload(createDemoSession())), {
    id,
    createdAt: Date.now() - 60_000,
    expiresAt: Date.now() - 1_000,
    size: 1,
    title: 'Expired demo',
    deleteTokenHash: hashDeleteToken(generateDeleteToken()),
  })

  await page.goto(`${SHARE_ORIGIN}/s/${id}`)
  await expect(page.getByTestId('share-viewer-expired')).toContainText(
    'Срок действия ссылки истёк',
  )
  await expect(page.getByTestId('share-session')).toHaveCount(0)
  await expect(page.getByTestId('share-dialog')).toHaveCount(0)
  await expect(page.getByTestId('share-publish')).toHaveCount(0)
})

test('opens a published large session', async ({ page }) => {
  test.setTimeout(120_000)
  const created = await publishViaApi(createBigDemoSession())

  await page.goto(created.url)
  await expect(page.getByTestId('session-title')).toContainText('Big demo', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('step-position')).toContainText('/5000', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('share-viewer-expiry')).toBeVisible()
})
