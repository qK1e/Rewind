import { expect, test } from '@playwright/test'
import { APP_VERSION } from './appVersion'

test('shows the app version and the changelog in the about dialog', async ({ page }) => {
  await page.goto('/')

  const versionButton = page.getByTestId('app-version')
  await expect(versionButton).toHaveText(`v${APP_VERSION}`)
  await expect(page.locator('.version')).toHaveCount(0)

  await versionButton.click()
  const dialog = page.getByTestId('about-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('О программе')
  await expect(dialog).toContainText(`v${APP_VERSION}`)
  await expect(dialog).toContainText('https://github.com/qK1e/Rewind/releases')
  await expect(dialog).toContainText('История изменений')
  await expect(dialog).toContainText('Воспроизведение сессий opencode')

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})
