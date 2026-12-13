import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const totalMs = demoReplay.totalMs
const stepCount = demoReplay.steps.length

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

test('space at the end of the timeline does not restart playback', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, totalMs)
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(totalMs))
  await expect(page.getByTestId('step-position')).toHaveText(`${stepCount}/${stepCount}`)

  await page.keyboard.press('Space')

  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(totalMs))
  await expect(page.getByTestId('step-position')).toHaveText(`${stepCount}/${stepCount}`)
})

test('play button at the end stays paused and points to restart', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, totalMs)
  const toggle = page.getByTestId('play-toggle')
  await expect(toggle).toHaveAttribute('title', /Начать заново/)

  await toggle.click()

  await expect(toggle).toHaveText('▶')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(totalMs))
})

test('step mode does not restart the last block at the end', async ({ page }) => {
  await loadDemoPaused(page)
  const stepMode = page.getByTestId('step-mode')
  await stepMode.click()
  await expect(stepMode).toHaveAttribute('aria-pressed', 'true')

  await seek(page, totalMs)
  const toggle = page.getByTestId('play-toggle')
  await expect(toggle).toHaveText('▶')

  await toggle.click()

  await expect(toggle).toHaveText('▶')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(totalMs))
  await expect(stepMode).toHaveAttribute('aria-pressed', 'true')
})

test('restart button starts playback from the beginning', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, totalMs)

  await page.getByTitle('Начать заново', { exact: true }).click()
  const toggle = page.getByTestId('play-toggle')
  await expect(toggle).toHaveText('❚❚')

  await toggle.click()
  await expect(toggle).toHaveText('▶')
  const value = Number(await page.getByTestId('scrubber').inputValue())
  expect(value).toBeLessThan(totalMs)
})
