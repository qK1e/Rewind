import { expect, test, type Page } from '@playwright/test'
import { createDemoSession, createLegacyDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())
const legacyReplay = buildReplay(createLegacyDemoSession())

const firstWriteIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)

if (firstWriteIndex < 0) throw new Error('demo session is missing the Counter write step')
const firstWrite = demoReplay.steps[firstWriteIndex]
const midTypingTime = Math.round(firstWrite.startMs + firstWrite.durationMs * 0.25)

const ariaEditIndex = demoReplay.steps.findIndex((step) => step.event.id === 'demo-8')
if (ariaEditIndex < 0) throw new Error('demo session is missing the aria-label edit step')
const ariaEdit = demoReplay.steps[ariaEditIndex]
const midAriaTypingTime = Math.round(ariaEdit.startMs + ariaEdit.durationMs * 0.6)

const coverageCreateIndex = demoReplay.steps.findIndex((step) => step.event.id === 'demo-6')
if (coverageCreateIndex < 0) throw new Error('demo session is missing the coverage step')
const coverageCreate = demoReplay.steps[coverageCreateIndex]
const midCoverageTime = Math.round(
  coverageCreate.startMs + coverageCreate.durationMs * 0.25,
)

const reasoningIndex = demoReplay.steps.findIndex((step) => step.event.kind === 'reasoning')
if (reasoningIndex < 0) throw new Error('demo session is missing the reasoning step')
const reasoning = demoReplay.steps[reasoningIndex]
const midReasoningTime = Math.round(reasoning.startMs + reasoning.durationMs * 0.5)
const nextAfterReasoning = demoReplay.steps[reasoningIndex + 1]

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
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

test('shows the Rewind product name', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveTitle('Rewind')
  await expect(page.locator('.brand')).toContainText('Rewind')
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

  await expect(page.locator('.xterm-rows')).toContainText(
    'removed generated coverage files',
    {
      timeout: 15_000,
    },
  )

  await fileItem(page, 'src/Counter.test.tsx').click()
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.test.tsx')
  await expect(page.locator('.cm-content')).toContainText("describe('Counter'")
})

test('replays a demo without reconstruction through tool replay', async ({ page }) => {
  await page.goto('/?demo=legacy')
  await expect(page.getByTestId('session-title')).toContainText('Demo', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, legacyReplay.totalMs)
  await fileItem(page, 'src/Counter.tsx').click()
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.locator('.cm-content')).toContainText('aria-label="increment counter"')
  await expect(fileItem(page, 'src/coverage.txt')).toHaveCount(0)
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

test('shows reconstructed bash changes without typing animation', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, midCoverageTime)
  await expect(page.getByTestId('code-path')).toHaveText('src/coverage.txt')
  await expect(page.getByText('печатает…')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('100% statements')
})

test('highlights the active reasoning block', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, midReasoningTime)
  const activeReasoning = page.locator('.reasoning.is-active')
  await expect(activeReasoning).toHaveCount(1)
  await expect(activeReasoning).toContainText('Нужно добавить проп')

  await seek(page, nextAfterReasoning.startMs)
  await expect(page.locator('.reasoning.is-active')).toHaveCount(0)
})

test('scrolls a large file to the edit being typed', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 420 })
  await page.goto('/?demo=1')

  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, 0)
  await seek(page, firstWrite.startMs + firstWrite.durationMs)
  await expect(page.locator('.cm-editor')).toBeVisible()
  expect(await page.locator('.cm-scroller').evaluate((element) => element.scrollTop)).toBe(0)

  await seek(page, midAriaTypingTime)
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.getByText('печатает…')).toBeVisible()
  await expect
    .poll(() => page.locator('.cm-scroller').evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0)

  const editVisible = await page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller')
    if (!scroller) return false
    const viewport = scroller.getBoundingClientRect()
    return Array.from(document.querySelectorAll('.cm-changed-line')).some((line) => {
      const rect = line.getBoundingClientRect()
      return rect.bottom > viewport.top && rect.top < viewport.bottom
    })
  })

  expect(editVisible).toBe(true)
})

test('shows console output almost instantly', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  const output = 'Test Files  1 passed (1)'
  const rows = page.locator('.xterm-rows')

  await seek(page, coverageCreate.startMs)
  await expect(rows).toContainText(output)

  await page.getByTestId('play-toggle').click()
  await expect(rows).toContainText(output, { timeout: 500 })
})

test('offers high playback speeds and keeps the selection', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await expect(page.getByTestId('speed-8')).toBeVisible()
  await expect(page.getByTestId('speed-16')).toBeVisible()

  await page.getByTestId('speed-16').click()
  await expect(page.getByTestId('speed-16')).toHaveClass(/is-active/)

  await seek(page, firstWrite.startMs + 10)
  await expect(page.getByTestId('speed-16')).toHaveClass(/is-active/)

  await page.getByTestId('step-next').click()
  await expect(page.getByTestId('speed-16')).toHaveClass(/is-active/)
})
