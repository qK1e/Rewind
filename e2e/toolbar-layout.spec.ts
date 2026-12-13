import { expect, test, type Page } from '@playwright/test'

async function loadDemoPaused(page: Page) {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

async function hasHorizontalOverflow(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .evaluate((element) => element.scrollWidth > element.clientWidth + 1)
}

test('группирует действия шапки и панели с доступными подписями', async ({ page }) => {
  await loadDemoPaused(page)

  await expect(
    page.locator('.app-header [role="group"][aria-label="Действия с сессией"]'),
  ).toBeVisible()
  await expect(
    page.locator('.app-header [role="group"][aria-label="Состояние сессии"]'),
  ).toBeAttached()
  await expect(
    page.locator('.transport [role="group"][aria-label="Воспроизведение"]'),
  ).toBeVisible()
  await expect(
    page.locator('.transport [role="group"][aria-label="Навигация по шагам"]'),
  ).toBeVisible()
  await expect(
    page.locator('.transport [role="group"][aria-label="Режимы просмотра"]'),
  ).toBeVisible()
  await expect(
    page.locator('.transport [role="group"][aria-label="Скорость воспроизведения"]'),
  ).toBeVisible()

  await expect(page.getByTestId('restart')).toHaveAttribute('aria-label', 'Начать заново')
  await expect(page.getByTestId('play-toggle')).toHaveAttribute('aria-label', 'Воспроизвести')
  await expect(page.getByTestId('step-next')).toHaveAttribute('aria-label', 'Следующий шаг')
})

test('переносит действия на узком экране без горизонтальной прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 900 })
  await loadDemoPaused(page)

  expect(await hasHorizontalOverflow(page, '.app-header')).toBe(false)
  expect(await hasHorizontalOverflow(page, '.transport')).toBe(false)

  // Все ключевые действия остаются доступными после переноса.
  for (const testId of [
    'play-toggle',
    'step-prev',
    'step-next',
    'focus-edits',
    'search-toggle',
    'step-mode',
    'tempo-cinematic',
    'speed-8',
  ]) {
    await expect(page.getByTestId(testId)).toBeVisible()
  }
})

test('держит панель в одну строку на широком экране', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await loadDemoPaused(page)

  expect(await hasHorizontalOverflow(page, '.transport')).toBe(false)
  await expect(page.getByTestId('step-position')).toBeVisible()
})
