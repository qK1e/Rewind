import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())
const finalMessageIndex = demoReplay.steps.findLastIndex(
  (step) => step.event.kind === 'assistant_message',
)

if (finalMessageIndex < 0) {
  throw new Error('demo session is missing the final assistant message')
}

const finalMessage = demoReplay.steps[finalMessageIndex]
const fullText = finalMessage.event.kind === 'assistant_message' ? finalMessage.event.text : ''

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

test('renders assistant Markdown with a code block and copy control', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, finalMessage.startMs + finalMessage.revealMs)

  const bubble = page.locator('.bubble.assistant.is-active')
  await expect(bubble.locator('[data-testid="markdown-body"]')).toBeVisible()

  const code = bubble.locator('.md-code-body code')
  await expect(code).toContainText('interface CounterProps')
  await expect(bubble.locator('.md-code-lang')).toContainText('tsx')
  await expect(bubble.locator('[data-testid="code-copy"]')).toBeVisible()
  await expect(bubble.locator('.markdown-body p')).not.toHaveCount(0)

  const position = await page.getByTestId('step-position').textContent()
  await bubble.locator('[data-testid="code-copy"]').click()
  await expect(page.getByTestId('step-position')).toHaveText(position ?? '')
})

test('reveals Markdown formatting as the message is typed', async ({ page }) => {
  await loadDemoPaused(page)

  const middle = finalMessage.startMs + Math.floor(finalMessage.revealMs * 0.55)
  await seek(page, middle)

  const bubble = page.locator('.bubble.assistant.is-active')
  await expect(bubble.locator('.md-code')).toBeVisible()
  const partialText = (await bubble.textContent()) ?? ''
  expect(partialText.length).toBeGreaterThan(0)
  expect(partialText.length).toBeLessThan(fullText.length)

  await seek(page, finalMessage.startMs + finalMessage.revealMs)
  await expect(bubble.locator('.md-code-body code')).toContainText('interface CounterProps')
  const fullRendered = (await bubble.textContent()) ?? ''
  expect(fullRendered.length).toBeGreaterThan(partialText.length)
})
