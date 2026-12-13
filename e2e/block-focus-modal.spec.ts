import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const stepCount = demoReplay.steps.length
const writeIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)

if (writeIndex < 0) throw new Error('demo session is missing the Counter write step')
const writeStep = demoReplay.steps[writeIndex]
const midWriteTime = Math.round(writeStep.startMs + writeStep.durationMs * 0.25)
const writeEnd = writeStep.startMs + writeStep.durationMs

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

  await page.getByTestId('block-focus-close').click()
  await expect(dialog).toBeHidden()
  await expect(playToggle).toHaveText('❚❚')
})

test('navigates between blocks inside the enlarged window', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })

  const playToggle = page.getByTestId('play-toggle')
  await playToggle.click()
  await expect(playToggle).toHaveText('▶')
  await seek(page, 0)
  await expect(page.getByTestId('step-position')).toHaveText(`1/${stepCount}`)

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await activeRow.getByTestId('block-expand').click()

  const dialog = page.getByTestId('block-focus-dialog')
  const position = page.getByTestId('block-focus-position')
  await expect(dialog).toBeVisible()
  await expect(position).toHaveText(`1/${stepCount}`)
  await expect(page.getByTestId('block-focus-prev')).toBeDisabled()

  await page.getByTestId('block-focus-next').click()
  await expect(position).toHaveText(`2/${stepCount}`)
  await expect(dialog).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await expect(position).toHaveText(`3/${stepCount}`)

  await page.keyboard.press('ArrowLeft')
  await expect(position).toHaveText(`2/${stepCount}`)

  await page.getByTestId('block-focus-close').click()
  await expect(dialog).toBeHidden()
  // Последний показанный в окне блок остаётся выбранным.
  await expect(page.getByTestId('step-position')).toHaveText(`2/${stepCount}`)
})

test('plays the current block from the enlarged window in step mode', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })

  const playToggle = page.getByTestId('play-toggle')
  await playToggle.click()
  await expect(playToggle).toHaveText('▶')
  await seek(page, writeStep.startMs)
  await expect(page.getByTestId('step-position')).toHaveText(`${writeIndex + 1}/${stepCount}`)

  await page.getByTestId('step-mode').click()
  await page.getByTestId('speed-16').click()

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await activeRow.getByTestId('block-expand').click()
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()

  await page.keyboard.press('Space')
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(writeEnd - 1))
  await expect(playToggle).toHaveText('▶')
  await expect(page.getByTestId('step-position')).toHaveText(`${writeIndex + 1}/${stepCount}`)
  await expect(page.getByTestId('block-focus-dialog')).toBeVisible()
})

test('closes only with the close button, not with Escape or a backdrop click', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })

  const playToggle = page.getByTestId('play-toggle')
  await playToggle.click()
  await expect(playToggle).toHaveText('▶')
  await seek(page, writeStep.startMs)

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await activeRow.getByTestId('block-expand').click()

  const dialog = page.getByTestId('block-focus-dialog')
  await expect(dialog).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()

  // Клик по затемнённому фону в углу окна не закрывает его.
  await page.getByTestId('block-focus-overlay').click({ position: { x: 4, y: 4 } })
  await expect(dialog).toBeVisible()

  await page.getByTestId('block-focus-close').click()
  await expect(dialog).toBeHidden()
})
