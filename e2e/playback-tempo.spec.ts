import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay, retimeReplay } from '../src/core/engine/replay'
import { DEFAULT_TIMING } from '../src/core/engine/timing'
import { formatTime } from '../src/lib/format'

const session = createDemoSession()
const cinematicReplay = buildReplay(session)
const realReplay = retimeReplay(cinematicReplay, { ...DEFAULT_TIMING, mode: 'real' })
const steps = cinematicReplay.steps
const switchIndex = 2
const switchStep = steps[switchIndex]
const switchTime = switchStep.startMs + switchStep.durationMs * 0.4
const realTime =
  realReplay.steps[switchIndex].startMs + realReplay.steps[switchIndex].durationMs * 0.4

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
}

test('shows cinematic as the default tempo and marks it explicitly', async ({ page }) => {
  await loadDemoPaused(page)

  await expect(page.getByTestId('tempo-cinematic')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('tempo-cinematic')).toHaveClass(/is-active/)
  await expect(page.getByTestId('tempo-real')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('tempo-real')).toBeEnabled()
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(cinematicReplay.totalMs),
  )
})

test('switches tempo without moving the step, starting playback or resetting speed', async ({
  page,
}) => {
  await loadDemoPaused(page)
  await seek(page, switchTime)
  await expect(page.getByTestId('step-position')).toHaveText(
    `${switchIndex + 1}/${steps.length}`,
  )
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(switchTime))
  await page.getByTestId('speed-8').click()

  await page.getByTestId('tempo-real').click()

  await expect(page.getByTestId('tempo-real')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('tempo-cinematic')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('speed-8')).toHaveClass(/is-active/)
  await expect(page.getByTestId('step-position')).toHaveText(
    `${switchIndex + 1}/${steps.length}`,
  )
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(realReplay.totalMs),
  )
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(realTime))

  await page.getByTestId('tempo-cinematic').click()

  await expect(page.getByTestId('tempo-cinematic')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(cinematicReplay.totalMs),
  )
  await expect(page.getByTestId('step-position')).toHaveText(
    `${switchIndex + 1}/${steps.length}`,
  )
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
})

test('disables the tempo switch without a session', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByTestId('tempo-cinematic')).toBeDisabled()
  await expect(page.getByTestId('tempo-real')).toBeDisabled()
})
