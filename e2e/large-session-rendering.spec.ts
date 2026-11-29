import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'

const demoReplay = buildReplay(createDemoSession())
const finalMessage = demoReplay.steps.findLast(
  (step) => step.event.kind === 'assistant_message',
)
if (!finalMessage) throw new Error('demo session is missing a final message')

interface MockSession {
  path: string
  title: string
  directory: string
}

const LARGE_SESSION: MockSession = {
  path: 'C:\\Users\\user\\.codex\\sessions\\rollout-large.jsonl',
  title: 'Large session',
  directory: 'C:\\mock\\project',
}

const LARGE_MESSAGES = 3000
const LARGE_FILES = 300

function largeSessionRecords(messages: number, files: number): string {
  const records: unknown[] = [
    {
      timestamp: '2026-01-01T00:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'large-session', cwd: LARGE_SESSION.directory },
    },
  ]

  for (let index = 0; index < messages; index += 1) {
    const role = index % 2 === 0 ? 'user' : 'assistant'
    const timestamp = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
    records.push({
      timestamp,
      type: 'response_item',
      payload: {
        type: 'message',
        role,
        content: [
          {
            type: role === 'user' ? 'input_text' : 'output_text',
            text: index === 0 ? LARGE_SESSION.title : `Message ${index}`,
          },
        ],
      },
    })

    if (index % 10 === 0 && index / 10 < files) {
      const fileIndex = index / 10
      records.push({
        timestamp,
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: {
            id: `file-${fileIndex}`,
            type: 'FileChange',
            status: 'completed',
            changes: {
              [`src/file-${fileIndex}.ts`]: {
                type: 'add',
                unified_diff: `@@ -0,0 +1,2 @@\n+export const value${fileIndex} = ${fileIndex}\n`,
              },
            },
          },
        },
      })
    }
  }

  return records.map((record) => JSON.stringify(record)).join('\n')
}

async function installLargeSessionMock(page: Page): Promise<void> {
  const rollout = largeSessionRecords(LARGE_MESSAGES, LARGE_FILES)
  await page.addInitScript(
    ({ session, text }: { session: MockSession; text: string }) => {
      const rows = [
        {
          path: session.path,
          title: session.title,
          directory: session.directory,
          createdAt: 1_700_000_000_000,
          origin: { platform: 'windows' },
        },
      ]
      ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
        invoke: async (command: string, args?: { path?: string }) => {
          if (command === 'opencode_list_sessions') return []
          if (command === 'codex_list_sessions') return rows
          if (command === 'load_text_session') {
            if (args?.path !== session.path) throw new Error('unexpected session path')
            return text
          }
          throw new Error(`unexpected command: ${command}`)
        },
        transformCallback: () => 1,
      }
    },
    { session: LARGE_SESSION, text: rollout },
  )
}

async function openLargeSession(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.getByText(LARGE_SESSION.title).click()
  await expect(page.getByTestId('session-title')).toHaveText(LARGE_SESSION.title)
  await expect(page.getByTestId('chat-scroll')).toBeVisible()
  await expect(page.getByTestId('file-tree')).toBeVisible()
}

async function seek(page: Page, timeMs: number): Promise<void> {
  await page
    .getByTestId('scrubber')
    .evaluate((element, value) => {
      const input = element as HTMLInputElement
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, timeMs)
}

async function seekToEnd(page: Page): Promise<void> {
  const max = await page
    .getByTestId('scrubber')
    .evaluate((element) => Number((element as HTMLInputElement).max))
  await seek(page, max)
}

async function scrollToBottom(page: Page, selector: string): Promise<void> {
  await page.locator(selector).evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  })
}

async function nearBottom(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).evaluate((element) => {
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    return distance <= 32
  })
}

async function activeRowVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="chat-scroll"]')
    const active = scroll?.querySelector('[data-step-index].is-active')
    if (!scroll || !active) return false
    const scrollRect = scroll.getBoundingClientRect()
    const rowRect = active.getBoundingClientRect()
    return rowRect.top >= scrollRect.top - 1 && rowRect.bottom <= scrollRect.bottom + 1
  })
}

test('limits mounted rows and navigates a long session', async ({ page }) => {
  await installLargeSessionMock(page)
  await openLargeSession(page)
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await seekToEnd(page)

  const totalSteps = await page
    .getByTestId('step-position')
    .evaluate((element) => Number(element.textContent?.split('/')[1] ?? 0))
  expect(totalSteps).toBeGreaterThan(3000)

  const mounted = await page.locator('[data-testid="chat-scroll"] [data-step-index]').count()
  expect(mounted).toBeGreaterThan(0)
  expect(mounted).toBeLessThan(200)

  await scrollToBottom(page, '[data-testid="chat-scroll"]')
  expect(await nearBottom(page, '[data-testid="chat-scroll"]')).toBe(true)

  await page.locator('[data-testid="chat-scroll"]').evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  })
  await page.getByTestId('step-prev').click()
  await expect.poll(() => activeRowVisible(page)).toBe(true)

  await page.getByTestId('step-next').click()
  await expect.poll(() => activeRowVisible(page)).toBe(true)

  const files = await page.locator('[data-testid="file-tree"] [data-testid="file-item"]').count()
  expect(files).toBeGreaterThan(0)
  expect(files).toBeLessThan(200)

  await scrollToBottom(page, '[data-testid="file-tree"] ul')
  expect(await nearBottom(page, '[data-testid="file-tree"] ul')).toBe(true)

  const firstFile = page.locator('[data-testid="file-tree"] [data-testid="file-item"]').first()
  const firstPath = await firstFile.getAttribute('data-path')
  await firstFile.click()
  await expect(
    page.locator(`[data-testid="file-item"][data-path="${firstPath}"]`),
  ).toHaveClass(/is-selected/)
})

test('keeps scroll position when clicking an old block in a long session', async ({ page }) => {
  await installLargeSessionMock(page)
  await openLargeSession(page)
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await seekToEnd(page)

  const chat = page.getByTestId('chat-scroll')
  await chat.evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll', { bubbles: true }))
  })
  await expect.poll(() => chat.evaluate((element) => element.scrollTop)).toBe(0)

  const before = await chat.evaluate((element) => element.scrollTop)
  const oldRow = chat.locator('[data-step-index="3"]')
  await expect(oldRow).toBeVisible()
  await oldRow.click()
  await expect(page.getByTestId('step-position')).toContainText('4/')

  await page.waitForTimeout(200)
  const after = await chat.evaluate((element) => element.scrollTop)
  expect(after).toBeLessThanOrEqual(before + 1)
  expect(await nearBottom(page, '[data-testid="chat-scroll"]')).toBe(false)
  await expect.poll(() => activeRowVisible(page)).toBe(true)
})

test('retro seek reveals an unmounted early block in a virtualized session', async ({
  page,
}) => {
  await installLargeSessionMock(page)
  await openLargeSession(page)
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await seekToEnd(page)

  const chat = page.getByTestId('chat-scroll')
  // Ранняя строка не смонтирована, поэтому показ идёт запасным путём по rowOffset.
  await expect(chat.locator('[data-step-index="0"]')).toHaveCount(0)

  await page.getByTestId('retro-scrubber').evaluate((element) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, '0')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

  await expect(page.getByTestId('step-position')).toContainText('1/')
  await expect.poll(() => activeRowVisible(page)).toBe(true)
  expect(await nearBottom(page, '[data-testid="chat-scroll"]')).toBe(false)
})

test('inactive rows do not re-render while the active step plays', async ({ page }) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toBeVisible()
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
  await seek(page, finalMessage.startMs)
  await page.getByTestId('play-toggle').click()

  await page.evaluate(() => {
    const scroll = document.querySelector('[data-testid="chat-scroll"]')
    if (!scroll) throw new Error('chat scroll not found')
    const initialRows = new Set(
      Array.from(scroll.querySelectorAll('[data-step-index]')).map((row) =>
        row.getAttribute('data-step-index'),
      ),
    )
    const state = { active: 0, inactive: 0 }
    ;(window as unknown as { __rowMutations: typeof state }).__rowMutations = state
    const observer = new MutationObserver((mutations) => {
      const activeIndex = scroll
        .querySelector('[data-step-index].is-active')
        ?.getAttribute('data-step-index')
      for (const mutation of mutations) {
        const target =
          mutation.target instanceof Element ? mutation.target : mutation.target.parentElement
        const row = target?.closest('[data-step-index]')
        if (!row) continue
        const index = row.getAttribute('data-step-index')
        if (!initialRows.has(index)) continue
        if (index === activeIndex) state.active += 1
        else state.inactive += 1
      }
    })
    observer.observe(scroll, { subtree: true, childList: true, characterData: true })
  })

  await page.waitForTimeout(1200)
  const mutations = await page.evaluate(
    () => (window as unknown as { __rowMutations: { active: number; inactive: number } }).__rowMutations,
  )
  expect(mutations.inactive).toBe(0)
  expect(mutations.active).toBeGreaterThan(0)
})
