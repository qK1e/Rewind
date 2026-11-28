import { expect, test, type Page } from '@playwright/test'
import { opencodeV2Raw } from '../src/core/__tests__/fixtures/opencodeV2'

async function installDegradedTauriMock(page: Page) {
  const raw = opencodeV2Raw()

  await page.addInitScript((session) => {
    const windows = {
      invoke: async (command: string) => {
        if (command === 'opencode_list_sessions') {
          return [
            {
              id: session.session.id,
              title: session.session.title,
              directory: session.session.directory,
              createdAt: session.session.time_created,
              updatedAt: session.session.time_updated,
            },
          ]
        }
        if (command === 'codex_list_sessions') return []
        if (command === 'opencode_load_session') return session
        if (command === 'opencode_snapshot_deltas') {
          return {
            steps: [],
            unavailable: 'git cat-file failed: Not a valid object name tree-a',
          }
        }
        throw new Error(`unexpected command ${command}`)
      },
      transformCallback: () => 1,
      unregisterCallback: () => {},
    }
    ;(window as unknown as { __TAURI_INTERNALS__: typeof windows }).__TAURI_INTERNALS__ =
      windows
  }, raw)
}

test('shows unavailable history when snapshot objects are gone', async ({ page }) => {
  await installDegradedTauriMock(page)
  await page.goto('/')

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog).toBeVisible()
  await dialog.locator('.session-row', { hasText: 'V2 session' }).click()

  await expect(page.getByTestId('session-title')).toHaveText('V2 session')
  await expect(page.getByTestId('reconstruction-unavailable-badge')).toBeVisible()
  await expect(page.getByTestId('reconstruction-unavailable-badge')).toContainText(
    'история изменений недоступна',
  )
  await expect(page.locator('.error-banner')).toHaveCount(0)
  await expect(page.getByTestId('loading-badge')).toHaveCount(0)
})
