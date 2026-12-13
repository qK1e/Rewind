import { expect, test, type Page } from '@playwright/test'
import { createClaudeDemoSession } from '../src/core/demo/claudeDemo'
import { buildReplay } from '../src/core/engine/replay'

const replay = buildReplay(createClaudeDemoSession())
const readIndex = replay.steps.findIndex(
  (step) => step.event.kind === 'tool' && step.event.callId === 'cd-read',
)

if (readIndex < 0) throw new Error('Claude demo is missing the read step')

const read = replay.steps[readIndex]
const fullPath = 'C:/work/claude-demo/src/Counter.tsx'

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function loadClaudeDemoPaused(page: Page) {
  await page.goto('/?demo=claude')
  await expect(page.getByTestId('session-title')).toContainText('configurable step', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

test('shortens tool card paths and remembers the toggle across reloads', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, read.startMs)

  const target = page.locator('.tool-card.is-active .tool-target').first()
  await expect(target).toHaveText('src/Counter.tsx')
  await expect(target).toHaveAttribute('title', fullPath)

  const toggle = page.getByTestId('shorten-paths-toggle')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(target).toHaveText(fullPath)

  await page.reload()
  await expect(page.getByTestId('session-title')).toContainText('configurable step', {
    timeout: 20_000,
  })
  await expect(page.getByTestId('shorten-paths-toggle')).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})
