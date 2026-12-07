import { expect, test } from '@playwright/test'
import { APP_VERSION } from './appVersion'

test('shows what is new once after the first launch', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('rewind.e2e.whatsNewSeeded')) return
    localStorage.removeItem('rewind.lastSeenVersion.v1')
    sessionStorage.setItem('rewind.e2e.whatsNewSeeded', '1')
  })

  await page.goto('/')

  const dialog = page.getByTestId('whats-new-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(`v${APP_VERSION}`)
  await expect(dialog).toContainText(/Added|Changed|Fixed/)

  await page.getByTestId('whats-new-close').click()
  await expect(dialog).toBeHidden()

  await page.reload()
  await expect(page.getByTestId('whats-new-dialog')).toHaveCount(0)
  await expect(page.getByTestId('app-version')).toHaveText(`v${APP_VERSION}`)
  expect(
    await page.evaluate(() => localStorage.getItem('rewind.lastSeenVersion.v1')),
  ).toBe(APP_VERSION)
})
