import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { buildFocusTimeline, changeIndices } from '../src/lib/editsFocus'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const editIndices = changeIndices(steps)
const focusTimeline = buildFocusTimeline(steps, editIndices)
const editCount = editIndices.length

const writeIndex = steps.findIndex(
  (step) => step.event.kind === 'tool' && step.event.tool.name === 'write_file',
)
if (writeIndex < 0 || writeIndex >= steps.length - 1) {
  throw new Error('demo session is missing a non-final write step')
}
if (editCount < 2) throw new Error('demo session needs at least two edits')

const writeEnd = steps[writeIndex].startMs + steps[writeIndex].durationMs
const firstEditEnd = focusTimeline.segments[0].focusEnd

const messageStep = steps.find((step) => step.event.kind === 'user_message')
if (!messageStep || messageStep.event.kind !== 'user_message' || !messageStep.event.text) {
  throw new Error('demo session is missing a user message')
}
const messageIndex = steps.indexOf(messageStep)
const messageText = messageStep.event.text

function stepLabel(index: number): string {
  return `${index + 1}/${steps.length}`
}

function focusLabel(index: number): string {
  return `${index + 1}/${editCount}`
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
  await seek(page, 0)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(0))
}

test('stops at the end of a block and plays the next one on demand', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, steps[writeIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(writeIndex))

  const toggle = page.getByTestId('step-mode')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle).toHaveClass(/is-active/)

  await page.getByTestId('speed-16').click()
  await page.getByTestId('play-toggle').click()

  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(writeEnd - 1))
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(writeIndex))
  await expect(page.getByText('печатает…')).toHaveCount(0)

  // Смена скорости на паузе не запускает воспроизведение и не снимает остановку.
  await page.getByTestId('speed-8').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(writeIndex))

  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(writeIndex + 1))
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
})

test('reveals the whole dialogue block when stopped at its end', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, messageStep.startMs)
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(messageIndex))

  await page.getByTestId('step-mode').click()
  await page.getByTestId('speed-16').click()
  await page.getByTestId('play-toggle').click()

  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(messageIndex))
  const bubble = page.locator('.chat-scroll .bubble.is-active p')
  await expect(bubble).toHaveCount(1)
  expect(await bubble.textContent()).toBe(messageText)
})

test('stops at the end of an edit in the edits focus mode', async ({ page }) => {
  await loadDemoPaused(page)

  const focus = page.getByTestId('focus-edits')
  await focus.click()
  await expect(focus).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('step-position')).toHaveText(focusLabel(0))

  const toggle = page.getByTestId('step-mode')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await page.getByTestId('speed-4').click()
  await page.getByTestId('play-toggle').click()

  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(firstEditEnd - 1))
  await expect(page.getByTestId('step-position')).toHaveText(focusLabel(0))
  await expect(page.locator('.chat-scroll .tool-card.is-active')).toHaveCount(1)

  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(focusLabel(1))

  // Переключение «Только правки» не выключает пошаговый режим.
  await focus.click()
  await expect(focus).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
})

test('resets the step mode when another session is loaded', async ({ page }) => {
  await loadDemoPaused(page)
  const toggle = page.getByTestId('step-mode')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await page.getByTestId('load-demo').click()
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})

test('disables the step toggle without a session', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('step-mode')).toBeDisabled()
})
