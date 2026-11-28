import { expect, test, type Page } from '@playwright/test'

interface MockCodexSession {
  id: string
  path: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
  origin: { platform: 'windows' | 'wsl'; distro?: string }
  agent?: { threadId: string; parentThreadId?: string; path?: string }
}

function codexSessions(count: number): MockCodexSession[] {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1
    const wsl = number % 2 === 0
    const directory = wsl ? '/home/user/project' : 'C:\\work\\project'
    const path = wsl
      ? `\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\sessions\\rollout-${number}.jsonl`
      : `C:\\Users\\user\\.codex\\sessions\\rollout-${number}.jsonl`
    return {
      id: `thread-${number}`,
      path,
      title: `Session ${number}`,
      directory,
      createdAt: 1_700_000_000_000 + number * 1_000,
      updatedAt: 1_700_000_000_000 + number * 1_000,
      origin: wsl
        ? { platform: 'wsl', distro: 'Ubuntu' }
        : { platform: 'windows' },
    }
  })
}

async function installTauriMock(
  page: Page,
  sessions: MockCodexSession[],
  delayMs = 0,
) {
  await page.addInitScript(
    (args: { rows: MockCodexSession[]; delayMs: number }) => {
      const { rows, delayMs } = args
      const windows = {
        invoke: async (command: string, args?: { path?: string }) => {
          if (delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, delayMs))
          }
          if (command === 'opencode_list_sessions') return []
          if (command === 'codex_list_sessions') return rows
          if (command === 'load_text_session') {
            const row = rows.find((candidate) => candidate.path === args?.path)
            const title = row?.title ?? 'Mock session'
            const cwd = row?.directory ?? 'C:\\mock'
            return [
              {
                timestamp: '2026-01-01T00:00:00.000Z',
                type: 'session_meta',
                payload: { id: row?.id ?? 'mock', cwd },
              },
              {
                timestamp: '2026-01-01T00:00:01.000Z',
                type: 'response_item',
                payload: {
                  type: 'message',
                  role: 'user',
                  content: [{ type: 'input_text', text: title }],
                },
              },
            ]
              .map((record) => JSON.stringify(record))
              .join('\n')
          }
          throw new Error(`unexpected command ${command}`)
        },
        transformCallback: () => 1,
        unregisterCallback: () => {},
      }
      ;(window as unknown as { __TAURI_INTERNALS__: typeof windows }).__TAURI_INTERNALS__ =
        windows
    },
    { rows: sessions, delayMs },
  )
}

test('opens the session window with search, groups and virtualized rows', async ({
  page,
}) => {
  await installTauriMock(page, codexSessions(500))
  await page.goto('/')

  await expect(page.getByTestId('open-sessions')).toHaveText('Сессии (500)')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Поиск по сессиям')).toBeFocused()
  await expect(dialog.getByText('500 локальных сессий')).toBeVisible()

  const renderedRows = await dialog.locator('.session-row').count()
  expect(renderedRows).toBeGreaterThan(0)
  expect(renderedRows).toBeLessThan(500)

  await expect(dialog.locator('.session-group')).toContainText('Codex · Windows')
  await expect(dialog.locator('.session-chip', { hasText: 'Ubuntu' })).toBeVisible()

  await dialog.getByLabel('Поиск по сессиям').fill('Session 499')
  await expect(dialog.locator('.session-row')).toHaveCount(1)
  await expect(dialog.locator('.session-row')).toContainText('Session 499')

  await dialog.getByLabel('Поиск по сессиям').fill('missing session')
  await expect(dialog.getByText('Ничего не найдено')).toBeVisible()

  await dialog.getByRole('button', { name: 'Сбросить фильтры' }).click()
  await expect(dialog.locator('.session-row').first()).toBeVisible()
})

test('shows a loading state while sessions are fetched', async ({ page }) => {
  await installTauriMock(page, codexSessions(3), 3_000)
  await page.goto('/')

  await expect(page.getByTestId('open-sessions')).toHaveText('Сессии…')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  const loading = dialog.getByTestId('sessions-loading')
  await expect(loading).toBeVisible()
  await expect(loading).toContainText('Загружаем сессии…')
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText('Загружаем сессии…')
  await expect(dialog.getByText('Локальных сессий нет')).toHaveCount(0)

  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '3 локальных сессий',
    { timeout: 10_000 },
  )
  await expect(loading).toHaveCount(0)
})

test('shows available sessions and hidden subagents consistently', async ({ page }) => {
  const rows = codexSessions(12).map((row, index) =>
    index < 4
      ? {
          ...row,
          agent: {
            threadId: row.id,
            parentThreadId: 'root-thread',
            path: `/root/agent-${index + 1}`,
          },
        }
      : row,
  )
  await installTauriMock(page, rows)
  await page.goto('/')

  await expect(page.getByTestId('open-sessions')).toHaveText('Сессии (8)')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(
    dialog.getByText('8 локальных сессий · 4 субагента скрыто'),
  ).toBeVisible()
  await expect(dialog.locator('.session-row')).toHaveCount(8)

  await dialog.locator('.session-chip', { hasText: 'Скрыты' }).click()
  await expect(dialog.getByText('12 локальных сессий')).toBeVisible()
  await expect(dialog.locator('.session-row')).toHaveCount(12)
})

test('truncates long titles with an ellipsis and keeps the full text', async ({ page }) => {
  const longTitle =
    'Improve the Codex session listing so that extremely long unbroken titles are truncated with an ellipsis instead of being silently clipped'
  const rows = codexSessions(1).map((row) => ({ ...row, title: longTitle }))
  await installTauriMock(page, rows)
  await page.goto('/')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  const title = dialog.locator('.session-row-title').first()
  await expect(title).toHaveAttribute('title', longTitle)

  const truncation = await title.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      textOverflow: style.textOverflow,
      overflow: style.overflow,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }
  })
  expect(truncation.textOverflow).toBe('ellipsis')
  expect(truncation.overflow).toBe('hidden')
  expect(truncation.scrollWidth).toBeGreaterThan(truncation.clientWidth)
})

test('filters by environment and opens the selected session', async ({ page }) => {  await installTauriMock(page, codexSessions(500))
  await page.goto('/')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.locator('.session-chip', { hasText: 'Ubuntu' }).click()
  await expect(dialog.locator('.session-group')).toHaveCount(1)
  await expect(dialog.locator('.session-group')).toContainText('Codex · Ubuntu')

  await dialog.getByLabel('Поиск по сессиям').fill('Session 500')
  await expect(dialog.locator('.session-row')).toHaveCount(1)
  await dialog.getByLabel('Поиск по сессиям').press('Enter')

  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('session-title')).toHaveText('Session 500')
  await expect(page.locator('.session-source')).toContainText('codex · WSL Ubuntu')
  await expect(page.locator('.session-source')).toContainText('/home/user/project')
})

test('closes the session window with Escape and with a backdrop click', async ({
  page,
}) => {
  await installTauriMock(page, codexSessions(3))
  await page.goto('/')

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await page.getByTestId('open-sessions').click()
  await expect(dialog).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('session-title')).toHaveCount(0)
})

test('shows an empty state when no local sessions are available', async ({ page }) => {
  await installTauriMock(page, [])
  await page.goto('/')

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog.locator('.session-empty strong')).toHaveText('Локальных сессий нет')
  await expect(dialog.getByRole('button', { name: 'Открыть файл…' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Демо' })).toBeVisible()
})
