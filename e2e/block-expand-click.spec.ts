import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const lastIndex = steps.length - 1

const userIndex = steps.findIndex((step) => step.event.kind === 'user_message')
const finalMessageIndex = steps.findLastIndex(
  (step) => step.event.kind === 'assistant_message',
)

if (userIndex < 0 || finalMessageIndex < 0) {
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

async function loadDemoPaused(page: Page) {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

test('opens an inactive block on click and jumps to its step', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, steps[lastIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${lastIndex + 1}/${steps.length}`)

  await page.locator('.bubble.user', { hasText: 'Добавь в Counter' }).click()

  const dialog = page.getByTestId('block-focus-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Добавь в Counter')
  await expect(page.getByTestId('step-position')).toHaveText(`${userIndex + 1}/${steps.length}`)
  await expect(page.locator('.bubble.user.is-active')).toHaveCount(1)

  await page.getByTestId('block-focus-close').click()
  await expect(dialog).toBeHidden()
})

test('opens the active block on click without changing the position', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, steps[lastIndex].startMs)

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await expect(activeRow).toBeVisible()
  const activeStep = await activeRow.getAttribute('data-step-index')
  const activeTime = await page.getByTestId('time-current').textContent()

  await activeRow.click()

  const dialog = page.getByTestId('block-focus-dialog')
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('time-current')).toHaveText(activeTime ?? '')
  await expect(activeRow).toHaveAttribute('data-step-index', activeStep ?? '')

  await page.getByTestId('block-focus-close').click()
  await expect(dialog).toBeHidden()
})

test('does not open the block when the code copy button is clicked', async ({ page }) => {
  await loadDemoPaused(page)
  const finalMessage = steps[finalMessageIndex]
  await seek(page, finalMessage.startMs + finalMessage.revealMs)

  const bubble = page.locator('.bubble.assistant.is-active')
  const copy = bubble.locator('[data-testid="code-copy"]')
  await expect(copy).toBeVisible()
  await copy.click()

  await expect(page.getByTestId('block-focus-dialog')).toHaveCount(0)
  await expect(copy).toHaveText('Скопировано')
})

test('does not open the block when text is selected inside it', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, steps[userIndex].startMs)

  const bubble = page.locator('.bubble.user.is-active')
  await expect(bubble).toBeVisible()
  const box = await bubble.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return

  await page.mouse.move(box.x + 12, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 12, box.y + box.height - 6, { steps: 6 })
  await page.mouse.up()

  const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '')
  expect(selected.trim().length).toBeGreaterThan(0)
  await expect(page.getByTestId('block-focus-dialog')).toHaveCount(0)
})
