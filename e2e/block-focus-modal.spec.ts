import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())
const writeIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)

if (writeIndex < 0) throw new Error('demo session is missing the Counter write step')
const writeStep = demoReplay.steps[writeIndex]
const midWriteTime = Math.round(writeStep.startMs + writeStep.durationMs * 0.25)

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

test('opens a block during playback and resumes after closing', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })

  const playToggle = page.getByTestId('play-toggle')

  // Ставим паузу и переходим в середину длинного шага, чтобы активный блок
  // не сменился между запуском воспроизведения и кликом по «развернуть».
  await playToggle.click()
  await expect(playToggle).toHaveText('▶')
  await seek(page, midWriteTime)

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await expect(activeRow).toBeVisible()
  const activeStep = await activeRow.getAttribute('data-step-index')

  await playToggle.click()
  await expect(playToggle).toHaveText('❚❚')
  await activeRow.getByTestId('block-expand').click()

  const dialog = page.getByTestId('block-focus-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('File written successfully.')
  await expect(playToggle).toHaveText('▶')
  await expect(activeRow).toHaveAttribute('data-step-index', activeStep ?? '')

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(playToggle).toHaveText('❚❚')
})
