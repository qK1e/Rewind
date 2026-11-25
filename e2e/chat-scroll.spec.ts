import { expect, test, type Locator, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { isNearBottom, type ScrollMetrics } from '../src/lib/scroll'

const demoReplay = buildReplay(createDemoSession())

const finalMessageIndex = demoReplay.steps.findLastIndex(
  (step) => step.event.kind === 'assistant_message',
)
const bashIndex = demoReplay.steps.findIndex(
  (step) => step.event.kind === 'tool' && step.event.tool.name === 'bash',
)
const editAfterBashIndex = demoReplay.steps.findIndex(
  (step, index) =>
    index > bashIndex &&
    step.event.kind === 'tool' &&
    step.event.tool.name === 'edit_file',
)

if (finalMessageIndex < 0 || bashIndex < 0 || editAfterBashIndex < 0) {
  throw new Error('demo session is missing expected scroll steps')
}

const finalMessage = demoReplay.steps[finalMessageIndex]
const bashStep = demoReplay.steps[bashIndex]
const editAfterBash = demoReplay.steps[editAfterBashIndex]

async function loadDemoPaused(page: Page) {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function metrics(locator: Locator): Promise<ScrollMetrics> {
  return locator.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
    clientHeight: element.clientHeight,
  }))
}

test('follows a growing dialogue block until the user scrolls up', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 360 })
  await loadDemoPaused(page)
  await seek(page, finalMessage.startMs)

  const scroll = page.getByTestId('chat-scroll')
  await expect
    .poll(async () => (await metrics(scroll)).scrollHeight)
    .toBeGreaterThan((await metrics(scroll)).clientHeight)

  await page.getByTestId('speed-0.5').click()
  await page.getByTestId('play-toggle').click()

  await page.waitForTimeout(500)
  const grown = await metrics(scroll)
  expect(grown.scrollHeight).toBeGreaterThan(grown.clientHeight)
  expect(isNearBottom(grown)).toBe(true)

  await scroll.evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })

  await page.waitForTimeout(1500)
  const held = await metrics(scroll)
  expect(held.scrollTop).toBeLessThan(10)
  expect(held.scrollHeight).toBeGreaterThan(grown.scrollHeight)

  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })

  await page.waitForTimeout(1500)
  expect(isNearBottom(await metrics(scroll))).toBe(true)

  await page.getByTestId('play-toggle').click()
})

test('follows active tool output and leaves inactive output alone', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 500 })
  await loadDemoPaused(page)
  await page.addStyleTag({ content: '.tool-output { max-height: 40px !important; }' })
  await seek(page, bashStep.startMs)

  await page.getByTestId('play-toggle').click()
  await page.waitForTimeout(1200)

  const row = page.locator('.tool-card', { hasText: 'npm test -- --run' }).locator('.tool-output')
  await expect(row).toBeVisible()
  const grown = await metrics(row)
  expect(grown.scrollHeight).toBeGreaterThan(grown.clientHeight)
  expect(isNearBottom(grown)).toBe(true)

  await row.evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })

  await page.waitForTimeout(800)
  const held = await metrics(row)
  expect(held.scrollTop).toBeLessThan(5)
  // Console output is revealed almost instantly now, so it may already be complete.
  expect(held.scrollHeight).toBeGreaterThanOrEqual(grown.scrollHeight)

  await page.getByTestId('play-toggle').click()
  await seek(page, editAfterBash.startMs + editAfterBash.durationMs * 0.5)

  const activeOutput = page.locator('.tool-card.is-active .tool-output')
  await expect(activeOutput).toBeVisible()
  expect((await metrics(row)).scrollTop).toBeLessThan(5)
  expect(isNearBottom(await metrics(activeOutput))).toBe(true)
})
