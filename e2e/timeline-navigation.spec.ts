import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const lastIndex = steps.length - 1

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

test('navigates between replay steps with buttons', async ({ page }) => {
  await loadDemoPaused(page)
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
  await expect(page.getByTestId('step-prev')).toBeDisabled()

  await page.getByTestId('step-next').click()
  await expect(page.getByTestId('step-position')).toHaveText(`2/${steps.length}`)
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(steps[1].startMs))
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await page.getByTestId('step-prev').click()
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(steps[0].startMs))

  await seek(page, steps[lastIndex].startMs)
  await expect(page.getByTestId('step-position')).toHaveText(
    `${steps.length}/${steps.length}`,
  )
  await expect(page.getByTestId('step-next')).toBeDisabled()

  await page.getByTestId('step-prev').click()
  await expect(page.getByTestId('step-position')).toHaveText(`${lastIndex}/${steps.length}`)
})

test('pauses playback when jumping to a step', async ({ page }) => {
  await loadDemoPaused(page)
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('❚❚')

  await page.getByTestId('step-next').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(`2/${steps.length}`)
})

test('disables step navigation without a session', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('step-position')).toHaveText('–/–')
  await expect(page.getByTestId('step-prev')).toBeDisabled()
  await expect(page.getByTestId('step-next')).toBeDisabled()
})

test('keeps step navigation inside the transport bar at 1200px', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await loadDemoPaused(page)
  await expect(page.getByTestId('step-position')).toBeVisible()

  const overflows = await page
    .locator('.transport')
    .evaluate((element) => element.scrollWidth > element.clientWidth)
  expect(overflows).toBe(false)
})

test('toggles playback and steps with keyboard shortcuts', async ({ page }) => {
  await loadDemoPaused(page)

  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('❚❚')
  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, 0)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('step-position')).toHaveText(`2/${steps.length}`)
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
})

test('toggles playback once when space is pressed on a focused button', async ({ page }) => {
  await loadDemoPaused(page)
  await page.getByTestId('step-next').focus()

  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('❚❚')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)

  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
})

test('ignores shortcuts with modifier keys', async ({ page }) => {
  await loadDemoPaused(page)

  await page.keyboard.press('Control+ArrowRight')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
})

test('ignores playback shortcuts in the timeline and editor', async ({ page }) => {
  await loadDemoPaused(page)

  await page.getByTestId('scrubber').focus()
  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
  await expect(page.getByTestId('scrubber')).toHaveValue('10')

  const writeIndex = steps.findIndex(
    (step) => step.event.kind === 'tool' && step.event.tool.name === 'write_file',
  )
  expect(writeIndex).toBeGreaterThanOrEqual(0)

  await seek(page, steps[writeIndex].startMs)
  await expect(page.locator('.cm-editor')).toBeVisible()
  await expect(page.getByTestId('step-position')).toHaveText(
    `${writeIndex + 1}/${steps.length}`,
  )

  await page.locator('.cm-content').focus()
  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('step-position')).toHaveText(
    `${writeIndex + 1}/${steps.length}`,
  )
})
