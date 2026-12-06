import { expect, test, type Page } from '@playwright/test'

interface MockCodexRow {
  id: string
  path: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
  origin: { platform: 'windows' }
}

function initialText(row: MockCodexRow): string {
  return [
    {
      timestamp: '2026-11-29T10:00:00.000Z',
      type: 'session_meta',
      payload: { id: row.id, cwd: row.directory },
    },
    {
      timestamp: '2026-11-29T10:00:01.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: row.title }],
      },
    },
    assistantRecord('Первый ответ'),
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
    .concat('\n')
}

function assistantRecord(text: string) {
  return {
    timestamp: '2026-11-29T10:00:05.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text }],
    },
  }
}

async function installLiveMock(page: Page) {
  const row: MockCodexRow = {
    id: 'thread-live',
    path: 'C:\\mock\\rollout-live.jsonl',
    title: 'Live session',
    directory: 'C:\\mock',
    createdAt: 1,
    updatedAt: 1,
    origin: { platform: 'windows' },
  }

  await page.addInitScript(
    (args: { row: MockCodexRow; text: string }) => {
      const live = { text: args.text, mtime: 1 }
      const encoder = new TextEncoder()
      const decoder = new TextDecoder()

      const windows = {
        invoke: async (command: string, callArgs?: Record<string, unknown>) => {
          if (command === 'opencode_list_sessions') return []
          if (command === 'codex_list_sessions') return [args.row]
          if (command === 'load_text_session') return live.text
          if (command === 'session_live_probe') {
            return { size: encoder.encode(live.text).length, mtimeMs: live.mtime }
          }
          if (command === 'session_live_read_tail') {
            const offset = Number(callArgs?.offset ?? 0)
            const bytes = encoder.encode(live.text)
            if (offset > bytes.length) {
              throw new Error(`source-rewritten: ${args.row.path} shrank`)
            }
            let end = 0
            for (let index = bytes.length - 1; index >= 0; index -= 1) {
              if (bytes[index] === 10) {
                end = index + 1
                break
              }
            }
            return {
              text: decoder.decode(bytes.slice(offset, end)),
              offset: end,
              eof: true,
            }
          }
          if (command === 'opencode_snapshot_deltas') {
            return { steps: [], unavailable: null }
          }
          throw new Error(`unexpected command ${command}`)
        },
        transformCallback: () => 1,
        unregisterCallback: () => {},
      }

      const target = window as unknown as {
        __TAURI_INTERNALS__: typeof windows
        __appendLive: (record: unknown) => void
        __truncateLive: () => void
      }
      target.__TAURI_INTERNALS__ = windows
      target.__appendLive = (record: unknown) => {
        live.text += `${JSON.stringify(record)}\n`
        live.mtime += 1
      }
      target.__truncateLive = () => {
        live.text = ''
        live.mtime += 1
      }
    },
    { row, text: initialText(row) },
  )
}

async function openLiveSession(page: Page) {
  await page.goto('/')
  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.locator('.session-row', { hasText: 'Live session' }).click()
  await expect(page.getByTestId('session-title')).toHaveText('Live session')
  await pause(page)
}

async function pause(page: Page) {
  const toggle = page.getByTestId('play-toggle')
  if ((await toggle.textContent())?.includes('❚❚')) await toggle.click()
  // Дожидаемся, пока пауза доедет до состояния: иначе live-обновление может
  // прийти раньше и продолжить воспроизведение вместо счётчика новых шагов.
  await expect(toggle).toHaveText('▶')
}

async function seek(page: Page, value: number) {
  await page.getByTestId('scrubber').evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(next))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

async function enableLive(page: Page) {
  await page.getByTestId('live-toggle').click()
  await expect(page.getByTestId('live-status')).toHaveText('слежение', {
    timeout: 15_000,
  })
}

test('adds appended lines as new steps without reloading the session', async ({
  page,
}) => {
  await installLiveMock(page)
  await openLiveSession(page)
  await enableLive(page)

  const position = page.getByTestId('step-position')
  const before = await position.textContent()

  await page.evaluate(
    (record) => (window as unknown as { __appendLive: (value: unknown) => void }).__appendLive(record),
    assistantRecord('live answer'),
  )

  await expect(page.getByTestId('live-new-steps')).toHaveText('+1', {
    timeout: 15_000,
  })
  const total = Number(before?.split('/')[1])
  await expect(position).toHaveText(new RegExp(`/${total + 1}$`))

  await page.getByTestId('live-new-steps').click()
  await expect(page.locator('.bubble.assistant').last()).toContainText('live answer')
})

test('keeps the playback position when new steps arrive mid-timeline', async ({
  page,
}) => {
  await installLiveMock(page)
  await openLiveSession(page)
  await seek(page, 150)
  await enableLive(page)

  const scrubber = page.getByTestId('retro-scrubber')
  const valueBefore = await scrubber.inputValue()
  const positionBefore = await page.getByTestId('step-position').textContent()

  await page.evaluate(
    (record) => (window as unknown as { __appendLive: (value: unknown) => void }).__appendLive(record),
    assistantRecord('later answer'),
  )

  await expect(page.getByTestId('live-new-steps')).toHaveText('+1', {
    timeout: 15_000,
  })
  await expect(scrubber).toHaveValue(valueBefore)
  await expect(page.getByTestId('step-position')).toContainText(
    `${positionBefore?.split('/')[0]}/`,
  )
  await expect(page.getByTestId('chat-new-steps')).toBeVisible()

  await page.getByTestId('live-new-steps').click()
  await expect(scrubber).not.toHaveValue(valueBefore)
  await expect(page.locator('.bubble.assistant').last()).toContainText('later answer')
})

async function installOpencodeLiveMock(page: Page) {
  const raw = {
    schema: 'v2',
    session: {
      id: 'ses-live',
      project_id: 'project-live',
      title: '',
      directory: 'C:/mock',
      time_created: 1,
      time_updated: 10,
    },
    messages: [
      { id: 'u1', type: 'user', time_created: 2, data: { text: 'OpenCode live', time: { created: 2 } } },
    ],
    parts: [],
  }

  await page.addInitScript((initial) => {
    const live = { changed: false }
    const version = () =>
      live.changed
        ? {
            schema: 'v2',
            timeUpdated: 20,
            messageCount: 2,
            partCount: 0,
            totalLength: 200,
            maxUpdated: 20,
          }
        : {
            schema: 'v2',
            timeUpdated: 10,
            messageCount: 1,
            partCount: 0,
            totalLength: 100,
            maxUpdated: 10,
          }

    const windows = {
      invoke: async (command: string, callArgs?: Record<string, unknown>) => {
        if (command === 'opencode_list_sessions') {
          return [
            {
              id: 'ses-live',
              title: 'OpenCode live',
              directory: 'C:/mock',
              createdAt: 1,
              updatedAt: 10,
            },
          ]
        }
        if (command === 'codex_list_sessions') return []
        if (command === 'opencode_load_session') return initial
        if (command === 'opencode_session_version') return version()
        if (command === 'opencode_load_session_since') {
          const since = callArgs?.since as { maxUpdated?: number } | undefined
          const hasNew = live.changed && Number(since?.maxUpdated ?? 0) < 20
          return {
            schema: 'v2',
            full: false,
            session: { ...initial.session, time_updated: live.changed ? 20 : 10 },
            messages: hasNew
              ? [
                  {
                    id: 'u2',
                    type: 'user',
                    time_created: 6,
                    data: { text: 'opencode live answer', time: { created: 6 } },
                  },
                ]
              : [],
            parts: [],
            locations: [],
          }
        }
        if (command === 'opencode_snapshot_deltas') return { steps: [], unavailable: null }
        throw new Error(`unexpected command ${command}`)
      },
      transformCallback: () => 1,
      unregisterCallback: () => {},
    }

    const target = window as unknown as {
      __TAURI_INTERNALS__: typeof windows
      __advanceOpencode: () => void
    }
    target.__TAURI_INTERNALS__ = windows
    target.__advanceOpencode = () => {
      live.changed = true
    }
  }, raw)
}

test('follows changes in an opencode session', async ({ page }) => {
  await installOpencodeLiveMock(page)
  await page.goto('/')
  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.locator('.session-row', { hasText: 'OpenCode live' }).click()
  await expect(page.getByTestId('session-title')).toHaveText('OpenCode live')
  await pause(page)
  await enableLive(page)

  await page.evaluate(() =>
    (window as unknown as { __advanceOpencode: () => void }).__advanceOpencode(),
  )

  await expect(page.getByTestId('live-new-steps')).toHaveText('+1', {
    timeout: 15_000,
  })
  await page.getByTestId('live-new-steps').click()
  await expect(page.locator('.bubble.user').last()).toContainText('opencode live answer')
})

test('keeps playing at the live end and plays appended steps automatically', async ({
  page,
}) => {
  await installLiveMock(page)
  await openLiveSession(page)
  await enableLive(page)

  const scrubber = page.getByTestId('scrubber')
  const total = await scrubber.evaluate((element) => Number((element as HTMLInputElement).max))
  await seek(page, Math.max(0, total - 40))
  await page.getByTestId('speed-16').click()
  await page.getByTestId('play-toggle').click()

  const toggle = page.getByTestId('play-toggle')
  await expect(toggle).toContainText('❚❚')
  await page.waitForTimeout(600)
  await expect(toggle).toContainText('❚❚')

  await page.evaluate(
    (record) => (window as unknown as { __appendLive: (value: unknown) => void }).__appendLive(record),
    assistantRecord('autoplayed answer'),
  )

  await expect(page.getByTestId('live-new-steps')).toHaveCount(0, {
    timeout: 15_000,
  })
  await expect(page.locator('.bubble.assistant').last()).toContainText('autoplayed answer', {
    timeout: 15_000,
  })
  await expect(toggle).toContainText('❚❚')
})

test('stops following and keeps the session when the source is truncated', async ({
  page,
}) => {
  await installLiveMock(page)
  await openLiveSession(page)
  await enableLive(page)

  const position = await page.getByTestId('step-position').textContent()
  await page.evaluate(() =>
    (window as unknown as { __truncateLive: () => void }).__truncateLive(),
  )

  await expect(page.getByTestId('live-error')).toContainText('уменьшился', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('session-title')).toHaveText('Live session')
  await expect(page.getByTestId('step-position')).toHaveText(position ?? '')
})