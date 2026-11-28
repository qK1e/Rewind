import { expect, test, type Page } from '@playwright/test'
import { opencodeV2Raw } from '../src/core/__tests__/fixtures/opencodeV2'

async function installTauriMock(page: Page) {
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
            steps: [
              {
                eventId: 'msg-asst:3',
                files: [
                  {
                    path: 'C:/work/project/src/app.ts',
                    kind: 'modify',
                    before: 'one',
                    after: 'two',
                    binary: false,
                  },
                ],
              },
            ],
            unavailable: null,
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

async function seek(page: Page, value: number) {
  await page.getByTestId('scrubber').evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(next))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

test('opens and replays a fresh opencode v2 session', async ({ page }) => {
  await installTauriMock(page)
  await page.goto('/')

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog).toBeVisible()
  await dialog.locator('.session-row', { hasText: 'V2 session' }).click()

  await expect(page.getByTestId('session-title')).toHaveText('V2 session')

  const toggle = page.getByTestId('play-toggle')
  if ((await toggle.textContent())?.includes('❚❚')) await toggle.click()

  const max = await page
    .getByTestId('scrubber')
    .evaluate((element) => Number((element as HTMLInputElement).max))
  await seek(page, max)

  await expect(page.locator('.bubble.user')).toContainText('Проверь файл и поправь')

  const file = page.locator(
    '[data-testid="file-item"][data-path="C:/work/project/src/app.ts"]',
  )
  await expect(file).toBeVisible()
  await file.click()
  await expect(page.getByTestId('code-path')).toHaveText('C:/work/project/src/app.ts')
  await expect(page.locator('.cm-content')).toContainText('two')
})
