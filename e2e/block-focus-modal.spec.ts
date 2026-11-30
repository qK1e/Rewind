import { expect, test } from '@playwright/test'

test('opens a block during playback and resumes after closing', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })

  const playToggle = page.getByTestId('play-toggle')
  await expect(playToggle).toHaveText('❚❚')

  const activeRow = page
    .locator('.bubble.is-active, .tool-card.is-active, .reasoning.is-active')
    .first()
  await expect(activeRow).toBeVisible()
  const activeStep = await activeRow.getAttribute('data-step-index')

  await activeRow.getByTestId('block-expand').click()

  const dialog = page.getByTestId('block-focus-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('покрой это тестом')
  await expect(playToggle).toHaveText('▶')
  await expect(activeRow).toHaveAttribute('data-step-index', activeStep ?? '')

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(playToggle).toHaveText('❚❚')
})
