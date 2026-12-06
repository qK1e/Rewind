import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { buildFocusTimeline, changeIndices } from '../src/lib/editsFocus'

const demoReplay = buildReplay(createDemoSession())
const demoSteps = demoReplay.steps
const demoFocus = buildFocusTimeline(demoSteps, changeIndices(demoSteps))
const userStep = demoSteps.findIndex(
  (step) => step.event.kind === 'user_message' && step.event.text.includes('настраиваемый шаг'),
)
const ariaEditStep = demoSteps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'edit_file' &&
    step.event.tool.newString.includes('increment counter'),
)
if (userStep < 0 || ariaEditStep < 0) {
  throw new Error('demo session is missing expected search steps')
}

async function loadDemoPaused(page: Page): Promise<void> {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

async function openSearch(page: Page): Promise<void> {
  await page.getByTestId('search-toggle').click()
  await expect(page.getByTestId('search-dialog')).toBeVisible()
}

async function fillSearch(page: Page, value: string): Promise<void> {
  await page.getByTestId('search-input').fill(value)
}

test('ищет по диалогу, подсвечивает совпадения и переходит к шагу', async ({ page }) => {
  await loadDemoPaused(page)
  await openSearch(page)
  await fillSearch(page, 'настраиваемый шаг')

  await expect(page.getByTestId('search-result').first()).toBeVisible()
  await expect(page.getByTestId('search-summary')).toContainText('Совпадений')
  await page.getByTestId('search-scope-dialogue').click()

  const userResult = page.locator(
    `[data-testid="search-result"][data-scope="dialogue"][data-step-index="${userStep}"]`,
  )
  await expect(userResult).toBeVisible()
  await userResult.click()

  await expect(page.getByTestId('search-dialog')).toHaveCount(0)
  await expect(page.getByTestId('step-position')).toHaveText(`${userStep + 1}/${demoSteps.length}`)
  await expect(page.locator('.bubble.user.is-active')).toContainText('настраиваемый шаг')
  await expect(page.locator('.bubble.user.is-active mark.search-match').first()).toBeVisible()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
})

test('ищет по точной фразе в файле и открывает версию на шаге', async ({ page }) => {
  await loadDemoPaused(page)
  await openSearch(page)
  await page.getByTestId('search-exact').check()
  await fillSearch(page, 'increment counter')
  await page.getByTestId('search-scope-files').click()

  const fileResult = page.locator(
    `[data-testid="search-result"][data-scope="files"][data-step-index="${ariaEditStep}"]`,
  )
  await expect(fileResult).toBeVisible()
  await expect(fileResult).toContainText('src/Counter.tsx')
  await fileResult.click()

  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.getByTestId('step-position')).toHaveText(
    `${ariaEditStep + 1}/${demoSteps.length}`,
  )
  await expect(page.locator('.cm-content')).toContainText('aria-label="increment counter"')
  await expect.poll(() => page.locator('.cm-search-match').count()).toBeGreaterThan(0)
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
})

test('в режиме «Только правки» не показывает шаги вне фильтра', async ({ page }) => {
  await loadDemoPaused(page)
  await openSearch(page)
  await fillSearch(page, 'настраиваемый шаг')
  await expect(page.getByTestId('search-result').first()).toBeVisible()
  await page.getByTestId('search-close').click()

  await page.getByTestId('focus-edits').click()
  await expect(page.getByTestId('focus-edits')).toHaveAttribute('aria-pressed', 'true')
  await openSearch(page)
  await expect(page.getByTestId('search-focus-hint')).toBeVisible()
  await expect(page.getByTestId('search-empty')).toBeVisible()

  await page.getByTestId('search-exact').check()
  await fillSearch(page, 'increment counter')
  await page.getByTestId('search-scope-files').click()
  const fileResult = page.locator(
    `[data-testid="search-result"][data-scope="files"][data-step-index="${ariaEditStep}"]`,
  )
  await expect(fileResult).toBeVisible()
  await fileResult.click()
  const focusPosition =
    demoFocus.segments.findIndex((segment) => segment.realIndex === ariaEditStep) + 1
  await expect(page.getByTestId('step-position')).toHaveText(
    `${focusPosition}/${demoFocus.segments.length}`,
  )
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
})

test('находит шаг в большой сессии и остаётся отзывчивым', async ({ page }) => {
  await page.goto('/?demo=big')
  await expect(page.getByTestId('session-title')).toContainText('5000', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await openSearch(page)
  await fillSearch(page, '4999')

  const result = page.locator('[data-testid="search-result"][data-step-index="4999"]')
  await expect(result.first()).toBeVisible({ timeout: 20_000 })
  await result.first().click()
  await expect(page.getByTestId('step-position')).toHaveText('5000/5000')
  await expect(page.locator('[data-step-index].is-active')).toContainText('4999')
})
