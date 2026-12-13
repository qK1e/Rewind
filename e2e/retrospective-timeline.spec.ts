import { expect, test, type Locator, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { isNearBottom, type ScrollMetrics } from '../src/lib/scroll'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const lastIndex = steps.length - 1
const lastStep = steps[lastIndex]

const userIndex = steps.findIndex((step) => step.event.kind === 'user_message')
const reasoningIndex = steps.findIndex((step) => step.event.kind === 'reasoning')

if (userIndex < 0 || reasoningIndex < 0) {
  throw new Error('demo session is missing expected dialogue steps')
}

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function seekRetro(page: Page, timeMs: number) {
  await page.getByTestId('retro-scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function loadDemoPaused(page: Page) {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

async function metrics(locator: Locator): Promise<ScrollMetrics> {
  return locator.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
    clientHeight: element.clientHeight,
  }))
}

async function activeRowVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="chat-scroll"]')
    const active = scroll?.querySelector('[data-step-index].is-active')
    if (!scroll || !active) return false
    const scrollRect = scroll.getBoundingClientRect()
    const rowRect = active.getBoundingClientRect()
    return rowRect.top < scrollRect.bottom && rowRect.bottom > scrollRect.top
  })
}

test('keeps later dialogue blocks when jumping to an old block', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, demoReplay.totalMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${steps.length}/${steps.length}`)

  const finalMessage = page.locator('.bubble.assistant', { hasText: 'Изменения применены' })
  await expect(finalMessage).toBeVisible()

  await page.locator('.reasoning', { hasText: 'Нужно добавить проп' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()
  await expect(page.getByTestId('step-position')).toHaveText(`${reasoningIndex + 1}/${steps.length}`)
  await expect(page.locator('.reasoning.is-active')).toContainText('Нужно добавить проп')

  // Активность ушла назад, а граница появления блоков осталась на месте.
  await expect(page.getByTestId('scrubber')).toHaveValue(String(demoReplay.totalMs))
  await expect(page.getByTestId('retro-scrubber')).toHaveValue(
    String(steps[reasoningIndex].startMs),
  )
  await expect(finalMessage).toBeVisible()
})

test('playback advances the retrospective cursor first and drags the current one', async ({
  page,
}) => {
  await loadDemoPaused(page)
  await seek(page, lastStep.startMs)

  await page.locator('.bubble.user', { hasText: 'Добавь в Counter' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()
  await expect(page.getByTestId('step-position')).toHaveText(`${userIndex + 1}/${steps.length}`)
  await expect(page.getByTestId('scrubber')).toHaveValue(String(lastStep.startMs))

  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('❚❚')
  await page.waitForTimeout(400)
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  const retro = Number(await page.getByTestId('retro-scrubber').inputValue())
  expect(retro).toBeGreaterThan(steps[userIndex].startMs)
  await expect(page.getByTestId('scrubber')).toHaveValue(String(lastStep.startMs))
})

test('the retro scrubber changes activity without hiding blocks', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, demoReplay.totalMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${steps.length}/${steps.length}`)

  await seekRetro(page, steps[reasoningIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${reasoningIndex + 1}/${steps.length}`)
  await expect(page.getByTestId('scrubber')).toHaveValue(String(demoReplay.totalMs))
  await expect(page.locator('.bubble.assistant', { hasText: 'Изменения применены' })).toBeVisible()
})

test('retro seek from the bottom shows the early block instead of the session end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 360 })
  await loadDemoPaused(page)
  await seek(page, demoReplay.totalMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${steps.length}/${steps.length}`)

  const scroll = page.getByTestId('chat-scroll')
  await expect
    .poll(async () => (await metrics(scroll)).scrollHeight)
    .toBeGreaterThan((await metrics(scroll)).clientHeight)
  expect(isNearBottom(await metrics(scroll))).toBe(true)

  await seekRetro(page, steps[userIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${userIndex + 1}/${steps.length}`)
  await expect.poll(() => activeRowVisible(page)).toBe(true)

  // Панель показала ранний блок минимальной прокруткой, а не ушла к концу сессии.
  expect(isNearBottom(await metrics(scroll))).toBe(false)
})

test('jumping to the last step keeps the panel at the bottom and following', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 600 })
  await loadDemoPaused(page)
  await seek(page, demoReplay.totalMs)
  await seekRetro(page, steps[userIndex].startMs)

  for (let index = userIndex; index < lastIndex; index += 1) {
    await page.getByTestId('step-next').click()
  }
  await expect(page.getByTestId('step-position')).toHaveText(`${steps.length}/${steps.length}`)

  const scroll = page.getByTestId('chat-scroll')
  expect(isNearBottom(await metrics(scroll))).toBe(true)

  await page.getByTestId('play-toggle').click()
  await page.waitForTimeout(600)
  await page.getByTestId('play-toggle').click()
  expect(isNearBottom(await metrics(scroll))).toBe(true)
})
