import { expect, test, type Locator, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { isNearBottom, type ScrollMetrics } from '../src/lib/scroll'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const lastIndex = steps.length - 1

const userIndex = steps.findIndex((step) => step.event.kind === 'user_message')
const secondUserIndex = steps.findIndex(
  (step, index) => index > userIndex && step.event.kind === 'user_message',
)
const reasoningIndex = steps.findIndex((step) => step.event.kind === 'reasoning')
const bashIndex = steps.findIndex(
  (step) => step.event.kind === 'tool' && step.event.tool.name === 'bash',
)

if (userIndex < 0 || secondUserIndex < 0 || reasoningIndex < 0 || bashIndex < 0) {
  throw new Error('demo session is missing expected dialogue steps')
}

async function metrics(locator: Locator): Promise<ScrollMetrics> {
  return locator.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
    clientHeight: element.clientHeight,
  }))
}

function stepLabel(index: number): string {
  return `${index + 1}/${steps.length}`
}

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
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

test('jumps to a step when an inactive dialogue block is clicked', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, steps[lastIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(lastIndex))

  await page.locator('.reasoning', { hasText: 'Нужно добавить проп' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(reasoningIndex))
  await expect(page.locator('.reasoning.is-active')).toContainText('Нужно добавить проп')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()

  const activeTime = await page.getByTestId('time-current').textContent()
  await page.locator('.reasoning.is-active').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await expect(page.getByTestId('time-current')).toHaveText(activeTime ?? '')
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()

  await seek(page, steps[lastIndex].startMs)
  await page.locator('.tool-card', { hasText: 'npm test -- --run' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(bashIndex))
  await expect(page.locator('.tool-card.is-active')).toContainText('npm test -- --run')
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()

  await seek(page, steps[lastIndex].startMs)
  await page.locator('.bubble.user', { hasText: 'Добавь в Counter' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(userIndex))
  await expect(page.locator('.bubble.user.is-active')).toContainText('Добавь в Counter')
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()
})

test('keeps scroll position when clicking an old block after scrolling up', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 360 })
  await loadDemoPaused(page)
  await seek(page, steps[lastIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(lastIndex))

  const chat = page.getByTestId('chat-scroll')
  await chat.evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  })
  await expect.poll(async () => (await metrics(chat)).scrollTop).toBe(0)

  const before = await metrics(chat)
  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight)

  const oldBlock = page.locator('.bubble.user').first()
  await expect(oldBlock).toBeVisible()
  await oldBlock.click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(userIndex))
  await expect(page.locator('.bubble.user.is-active')).toBeVisible()

  const after = await metrics(chat)
  expect(after.scrollTop).toBeLessThanOrEqual(before.scrollTop + 1)

  const blockBox = await page.locator('.bubble.user.is-active').boundingBox()
  const chatBox = await chat.boundingBox()
  expect(blockBox).not.toBeNull()
  expect(chatBox).not.toBeNull()
  if (blockBox && chatBox) {
    expect(blockBox.y).toBeGreaterThanOrEqual(chatBox.y - 1)
    expect(blockBox.y + blockBox.height).toBeLessThanOrEqual(chatBox.y + chatBox.height + 1)
  }
})

test('keeps a clicked block visible and resumes following after manual scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 360 })
  await loadDemoPaused(page)
  await seek(page, steps[secondUserIndex + 1].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(secondUserIndex + 1))

  const chat = page.getByTestId('chat-scroll')
  const before = await metrics(chat)

  await page.locator('.bubble.user', { hasText: 'Отлично. Добавь ещё aria-label' }).click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
  await page.getByTestId('block-focus-close').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeHidden()
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(secondUserIndex))
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  const after = await metrics(chat)
  expect(after.scrollTop).toBeLessThanOrEqual(before.scrollTop)

  const activeBlock = page.locator('.bubble.user.is-active')
  await expect(activeBlock).toBeVisible()
  const blockBox = await activeBlock.boundingBox()
  const chatBox = await chat.boundingBox()
  expect(blockBox).not.toBeNull()
  expect(chatBox).not.toBeNull()
  if (blockBox && chatBox) {
    expect(blockBox.y).toBeGreaterThanOrEqual(chatBox.y - 1)
    expect(blockBox.y + blockBox.height).toBeLessThanOrEqual(chatBox.y + chatBox.height + 1)
  }

  await chat.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  })

  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('❚❚')
  await page.waitForTimeout(600)
  expect(isNearBottom(await metrics(chat))).toBe(true)
  await page.getByTestId('play-toggle').click()
})
