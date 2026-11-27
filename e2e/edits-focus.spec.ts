import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import { buildFocusTimeline, changeIndices } from '../src/lib/editsFocus'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const steps = demoReplay.steps
const editIndices = changeIndices(steps)
const focusTimeline = buildFocusTimeline(steps, editIndices)
const editCount = editIndices.length
const focusTotal = focusTimeline.totalMs

if (editCount === 0) {
  throw new Error('demo session is missing file edits')
}

function stepLabel(index: number): string {
  return `${index + 1}/${steps.length}`
}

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
  await expect(page.getByTestId('step-position')).toHaveText(`1/${steps.length}`)
}

async function installTauriMock(page: Page) {
  await page.addInitScript(() => {
    const windows = {
      invoke: async (command: string) => {
        if (command === 'opencode_list_sessions') return []
        if (command === 'codex_list_sessions') {
          return [
            {
              id: 'mock',
              path: 'C:\\mock\\rollout.jsonl',
              title: 'Mock session',
              directory: 'C:\\mock',
              createdAt: 0,
              updatedAt: 0,
              origin: { platform: 'windows' },
            },
          ]
        }
        throw new Error(`unexpected command ${command}`)
      },
      transformCallback: () => 1,
      unregisterCallback: () => {},
    }
    ;(window as unknown as { __TAURI_INTERNALS__: typeof windows }).__TAURI_INTERNALS__ =
      windows
  })
}

test('focus switch shows only edits and compresses the timeline', async ({ page }) => {
  await loadDemoPaused(page)
  const toggle = page.getByTestId('focus-edits')

  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(demoReplay.totalMs),
  )

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${editCount}`)
  await expect(page.getByTestId('scrubber')).toHaveAttribute('max', String(focusTotal))
  await expect(page.locator('.chat-scroll .tool-card')).toHaveCount(1)
  await expect(page.locator('.chat-scroll .bubble')).toHaveCount(0)
  await expect(page.locator('.chat-scroll .reasoning')).toHaveCount(0)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(demoReplay.totalMs),
  )
  await expect(page.getByTestId('step-position')).toHaveText(stepLabel(editIndices[0]))
})

test('toggles focus mode with F and ignores the code editor', async ({ page }) => {
  await loadDemoPaused(page)
  const toggle = page.getByTestId('focus-edits')

  await page.keyboard.press('f')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  // Редактор кода доступен только для чтения и не получает фокус кликом,
  // поэтому проверяем обработчик на реальном DOM-узле редактора.
  await expect(page.locator('.cm-editor')).toBeVisible()
  await page.locator('.cm-content').evaluate((element) => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))
  })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await page.locator('.app-header').click()
  await page.keyboard.press('f')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})

test('navigates between edits with buttons and arrows', async ({ page }) => {
  await loadDemoPaused(page)
  await page.getByTestId('focus-edits').click()

  await expect(page.getByTestId('step-position')).toHaveText(`1/${editCount}`)
  await expect(page.getByTestId('step-prev')).toBeDisabled()

  await page.getByTestId('step-next').click()
  await expect(page.getByTestId('step-position')).toHaveText(`2/${editCount}`)
  await expect(page.getByTestId('time-current')).toHaveText(
    formatTime(focusTimeline.segments[1].focusStart),
  )

  await page.getByTestId('step-prev').click()
  await expect(page.getByTestId('step-position')).toHaveText(`1/${editCount}`)

  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('step-position')).toHaveText(`2/${editCount}`)
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('step-position')).toHaveText(`1/${editCount}`)

  await seek(page, focusTotal)
  await expect(page.getByTestId('step-position')).toHaveText(`${editCount}/${editCount}`)
  await expect(page.getByTestId('step-next')).toBeDisabled()

  await page.getByTestId('step-prev').click()
  await expect(page.getByTestId('step-position')).toHaveText(`${editCount - 1}/${editCount}`)
  await expect(page.locator('.chat-scroll .tool-card.is-active')).toContainText(
    'rm src/coverage.txt',
  )
})

test('does not toggle focus mode while the session search is focused', async ({ page }) => {
  await installTauriMock(page)
  await loadDemoPaused(page)

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  const search = dialog.getByLabel('Поиск по сессиям')
  await expect(search).toBeFocused()

  await page.keyboard.press('f')
  await expect(search).toHaveValue('f')
  await expect(page.getByTestId('focus-edits')).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('opens a new session without the edits filter', async ({ page }) => {
  await loadDemoPaused(page)
  const toggle = page.getByTestId('focus-edits')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await page.getByTestId('load-demo').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('scrubber')).toHaveAttribute(
    'max',
    String(demoReplay.totalMs),
  )
})
