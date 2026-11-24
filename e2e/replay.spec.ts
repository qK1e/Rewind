import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())

const firstWriteIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)

if (firstWriteIndex < 0) throw new Error('demo session is missing the Counter write step')
const firstWrite = demoReplay.steps[firstWriteIndex]
const midTypingTime = Math.round(firstWrite.startMs + firstWrite.durationMs * 0.25)

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    input.value = String(value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

function fileItem(page: Page, path: string) {
  return page.locator(`[data-testid="file-item"][data-path="${path}"]`)
}

test('shows onboarding and the browser-mode hint', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('button', { name: 'Запустить демо' })).toBeVisible()
  await expect(page.getByText('Браузерный режим')).toBeVisible()
  await expect(page.getByTestId('session-title')).toHaveCount(0)
})

test('replays the demo to its final state', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('load-demo').click()

  await expect(page.getByTestId('session-title')).toContainText(
    'Demo: add configurable step',
  )
  await expect(page.locator('.cm-editor')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('code-path')).toContainText('Counter', {
    timeout: 20_000,
  })

  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, demoReplay.totalMs)

  await fileItem(page, 'src/Counter.tsx').click()
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.locator('.cm-content')).toContainText('aria-label="increment counter"')

  await expect(page.locator('.xterm-rows')).toContainText('Tests  2 passed', {
    timeout: 15_000,
  })

  await fileItem(page, 'src/Counter.test.tsx').click()
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.test.tsx')
  await expect(page.locator('.cm-content')).toContainText("describe('Counter'")
})

test('types code progressively and honours playback speed', async ({ page }) => {
  await page.goto('/?demo=1')

  await expect(page.getByTestId('session-title')).toContainText('Demo', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, midTypingTime)
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.getByText('печатает…')).toBeVisible()
  await expect(page.locator('.cm-changed-line').first()).toBeVisible()

  const before = await page.locator('.cm-content').innerText()

  await page.getByTestId('speed-4').click()
  await expect(page.getByTestId('speed-4')).toHaveClass(/is-active/)
  await page.getByTestId('play-toggle').click()
  await page.waitForTimeout(400)
  await page.getByTestId('play-toggle').click()

  const after = await page.locator('.cm-content').innerText()
  expect(after.length).toBeGreaterThan(before.length)
  await expect(page.getByTestId('speed-4')).toHaveClass(/is-active/)
})
