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

test('marks a session as favorite without opening it and persists the mark', async ({
  page,
}) => {
  await installTauriMock(page, codexSessions(3))
  await page.goto('/')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  const row = dialog.locator('.session-row-wrap', { hasText: 'Session 1' })
  await row.getByRole('button', { name: 'В избранное' }).click()

  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('session-title')).toHaveCount(0)
  const pressed = row.getByRole('button', { name: 'Убрать из избранного' })
  await expect(pressed).toHaveAttribute('aria-pressed', 'true')

  const favoriteChip = dialog.locator('.session-chip', { hasText: 'Избранное' })
  await expect(favoriteChip).toContainText('1')
  await favoriteChip.click()
  await expect(dialog.locator('.session-row')).toHaveCount(1)
  await expect(dialog.locator('.session-row')).toContainText('Session 1')

  await page.reload()
  await page.getByTestId('open-sessions').click()

  const reloaded = page.getByRole('dialog', { name: 'Выбор сессии' })
  const reloadedChip = reloaded.locator('.session-chip', {
    hasText: 'Избранное',
  })
  await expect(reloadedChip).toContainText('1')
  await reloadedChip.click()
  await expect(reloaded.locator('.session-row')).toHaveCount(1)
  await expect(reloaded.locator('.session-row')).toContainText('Session 1')
})

test('favorites an already open session from the header', async ({ page }) => {
  await installTauriMock(page, codexSessions(3))
  await page.goto('/')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.locator('.session-row', { hasText: 'Session 2' }).click()
  await expect(page.getByTestId('session-title')).toHaveText('Session 2')

  const headerFavorite = page.locator('.session-heading-favorite')
  await expect(headerFavorite).toHaveAttribute('aria-pressed', 'false')
  await headerFavorite.click()
  await expect(headerFavorite).toHaveAttribute('aria-pressed', 'true')
  await expect(headerFavorite).toHaveAttribute(
    'aria-label',
    'Убрать из избранного',
  )

  await page.getByTestId('open-sessions').click()
  const reopened = page.getByRole('dialog', { name: 'Выбор сессии' })
  const favoriteChip = reopened.locator('.session-chip', {
    hasText: 'Избранное',
  })
  await expect(favoriteChip).toContainText('1')
  await favoriteChip.click()
  await expect(reopened.locator('.session-row')).toHaveCount(1)
  await expect(reopened.locator('.session-row')).toContainText('Session 2')
})

test('filters by project, combines it with favorites and resets filters', async ({
  page,
}) => {
  await installTauriMock(page, codexSessions(6))
  await page.goto('/')
  await page.getByTestId('open-sessions').click()

  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  const projectSelect = dialog.getByLabel('Фильтр по проекту')
  await expect(
    projectSelect.locator('option', { hasText: 'C:/work/project' }),
  ).toContainText('(3)')
  await expect(
    projectSelect.locator('option', { hasText: '/home/user/project' }),
  ).toContainText('(3)')
  await projectSelect.selectOption('C:/work/project')
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '3 из 6 сессий',
  )
  await expect(dialog.locator('.session-group')).toHaveCount(1)
  await expect(dialog.locator('.session-group')).toContainText(
    'Codex · Windows',
  )

  const row = dialog.locator('.session-row-wrap', { hasText: 'Session 3' })
  await row.getByRole('button', { name: 'В избранное' }).click()
  await dialog.locator('.session-chip', { hasText: 'Избранное' }).click()
  await expect(dialog.locator('.session-row')).toHaveCount(1)
  await expect(dialog.locator('.session-row')).toContainText('Session 3')
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '1 из 6 сессий',
  )

  await dialog
    .getByLabel('Поиск по сессиям')
    .fill('missing session')
  await expect(dialog.getByText('Ничего не найдено')).toBeVisible()
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '0 из 6 сессий',
  )

  await dialog.getByRole('button', { name: 'Сбросить фильтры' }).click()
  await expect(dialog.locator('.session-row')).toHaveCount(6)
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '6 локальных сессий',
  )
  await expect(
    dialog.locator('.session-chip', { hasText: 'Избранное' }),
  ).toContainText('1')
})

test('finds a new session after refreshing without restarting the app', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let count = 3
    const rows = (total: number) =>
      Array.from({ length: total }, (_, index) => ({
        id: `thread-${index + 1}`,
        path: `C:\\Users\\user\\.codex\\sessions\\rollout-${index + 1}.jsonl`,
        title: `Session ${index + 1}`,
        directory: 'C:\\work\\project',
        createdAt: 1_700_000_000_000 + index * 1_000,
        updatedAt: 1_700_000_000_000 + index * 1_000,
        origin: { platform: 'windows' },
      }))
    ;(
      window as unknown as { __REWIND_E2E_ADD_SESSION__: () => void }
    ).__REWIND_E2E_ADD_SESSION__ = () => {
      count += 1
    }
    ;(
      window as unknown as { __TAURI_INTERNALS__: unknown }
    ).__TAURI_INTERNALS__ = {
      invoke: async (command: string) => {
        if (command === 'opencode_list_sessions') return []
        if (command === 'codex_list_sessions') return rows(count)
        throw new Error(`unexpected command ${command}`)
      },
      transformCallback: () => 1,
      unregisterCallback: () => {},
    }
  })

  await page.goto('/')
  await expect(page.getByTestId('open-sessions')).toHaveText('Сессии (3)')

  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await expect(dialog.locator('.session-row')).toHaveCount(3)
  await expect(dialog.getByTestId('refresh-sessions')).toBeVisible()

  // В источнике появляется новая сессия после запуска приложения.
  await page.evaluate(() =>
    (
      window as unknown as { __REWIND_E2E_ADD_SESSION__: () => void }
    ).__REWIND_E2E_ADD_SESSION__(),
  )
  await dialog.getByTestId('refresh-sessions').click()

  await expect(dialog.locator('.session-row')).toHaveCount(4)
  await expect(dialog.locator('.session-row', { hasText: 'Session 4' })).toBeVisible()
  await expect(dialog.locator('.session-modal-subtitle')).toHaveText(
    '4 локальных сессий',
  )
  await expect(page.getByTestId('open-sessions')).toHaveText('Сессии (4)')
})
