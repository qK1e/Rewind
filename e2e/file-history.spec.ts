import { expect, test, type Page } from '@playwright/test'
import { parseCodexTranscript } from '../src/core/adapters/codex'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay, sessionChangeIndices } from '../src/core/engine/replay'
import { formatTime } from '../src/lib/format'

const demoReplay = buildReplay(createDemoSession())
const sessionChanges = sessionChangeIndices(demoReplay.steps)

const firstWriteIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)
const firstEditIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'edit_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)
const testWriteIndex = demoReplay.steps.findIndex(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.test.tsx',
)
const coverageCreateIndex = demoReplay.steps.findIndex((step) => step.event.id === 'demo-6')
const coverageDeleteIndex = demoReplay.steps.findIndex((step) => step.event.id === 'demo-6b')

if (
  firstWriteIndex < 0 ||
  firstEditIndex < 0 ||
  testWriteIndex < 0 ||
  coverageCreateIndex < 0 ||
  coverageDeleteIndex < 0
) {
  throw new Error('demo session is missing expected file changes')
}

const firstWrite = demoReplay.steps[firstWriteIndex]
const firstEdit = demoReplay.steps[firstEditIndex]
const testWrite = demoReplay.steps[testWriteIndex]
const coverageCreate = demoReplay.steps[coverageCreateIndex]
const coverageDelete = demoReplay.steps[coverageDeleteIndex]

function fileItem(page: Page, path: string) {
  return page.locator(`[data-testid="file-item"][data-path="${path}"]`)
}

function sessionPosition(index: number): string {
  return `${sessionChanges.indexOf(index) + 1}/${sessionChanges.length}`
}

async function loadDemoPaused(page: Page) {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

test('switches between after, diff and before states of a change', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, firstEdit.startMs)

  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.getByTestId('view-after')).toHaveClass(/is-active/)
  await expect(page.getByTestId('file-change-position')).toHaveText('2/3')
  await expect(page.locator('.cm-content')).toContainText('interface CounterProps')

  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('view-diff')).toHaveClass(/is-active/)
  await expect(page.getByTestId('diff-view')).toContainText('-export function Counter() {')
  await expect(page.getByTestId('diff-view')).toContainText('+interface CounterProps {')

  await page.getByTestId('view-before').click()
  await expect(page.locator('.diff-view')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('export function Counter() {')
  await expect(page.locator('.cm-content')).not.toContainText('interface CounterProps')

  await page.getByTestId('view-after').click()
  await expect(page.locator('.cm-content')).toContainText('interface CounterProps')
})

test('shows reconstructed bash changes and removes deleted files', async ({ page }) => {
  await loadDemoPaused(page)

  await seek(page, coverageCreate.startMs)
  await expect(page.getByTestId('code-path')).toHaveText('src/coverage.txt')
  await expect(fileItem(page, 'src/coverage.txt')).toHaveCount(1)
  await expect(fileItem(page, 'src/coverage.json')).toHaveCount(1)
  await expect(page.locator('.cm-content')).toContainText('100% statements')
  await expect(page.getByText('печатает…')).toHaveCount(0)

  await seek(page, coverageDelete.startMs)
  await expect(page.getByTestId('code-path')).toHaveText('src/coverage.txt')
  await expect(fileItem(page, 'src/coverage.txt')).toHaveCount(0)
  await expect(fileItem(page, 'src/coverage.json')).toHaveCount(0)
  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('diff-view')).toContainText('-Counter.tsx | 100% statements')
})

test('navigates between file and session changes', async ({ page }) => {
  await loadDemoPaused(page)
  await seek(page, firstEdit.startMs)
  await expect(page.getByTestId('file-change-position')).toHaveText('2/3')
  await expect(page.getByTestId('session-change-position')).toHaveText(
    sessionPosition(firstEditIndex),
  )

  await page.getByTestId('file-change-prev').click()
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(firstWrite.startMs))
  await expect(page.getByTestId('file-change-position')).toHaveText('1/3')
  await expect(page.getByTestId('file-change-prev')).toBeDisabled()
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.locator('.cm-content')).not.toContainText('interface CounterProps')

  await page.getByTestId('file-change-next').click()
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(firstEdit.startMs))
  await expect(page.getByTestId('file-change-position')).toHaveText('2/3')
  await expect(page.locator('.cm-content')).toContainText('interface CounterProps')

  await seek(page, 0)
  await expect(page.getByTestId('session-change-prev')).toBeDisabled()
  await page.getByTestId('session-change-next').click()
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(firstWrite.startMs))
  await expect(page.getByTestId('session-change-position')).toHaveText(
    sessionPosition(firstWriteIndex),
  )
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')

  await page.getByTestId('session-change-next').click()
  await page.getByTestId('session-change-next').click()
  await expect(page.getByTestId('time-current')).toHaveText(formatTime(testWrite.startMs))
  await expect(page.getByTestId('session-change-position')).toHaveText(
    sessionPosition(testWriteIndex),
  )
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.test.tsx')
  await expect(page.locator('.cm-content')).toContainText("describe('Counter'")
})

const PATCH_ONLY_SESSION = {
  path: 'C:\\Users\\user\\.codex\\sessions\\patch-only.jsonl',
  title: 'Patch only session',
  directory: 'C:\\mock\\project',
}

const PATCH_ONLY_FILE = 'src/ImportWeeklyNewsContactOperation.php'

function patchOnlySessionText(): string {
  const records = [
    {
      timestamp: '2026-01-01T00:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'patch-only-session', cwd: PATCH_ONLY_SESSION.directory },
    },
    {
      timestamp: '2026-01-01T00:00:01.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: PATCH_ONLY_SESSION.title }],
      },
    },
    {
      timestamp: '2026-01-01T00:00:02.000Z',
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        item: {
          id: 'patch-only-change',
          type: 'FileChange',
          status: 'completed',
          changes: {
            [PATCH_ONLY_FILE]: {
              type: 'update',
              unified_diff: '@@ -1,1 +1,2 @@\n <?php\n+// apply weekly news contact\n',
            },
          },
        },
      },
    },
    {
      timestamp: '2026-01-01T00:00:03.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Готово.' }],
      },
    },
  ]

  return records.map((record) => JSON.stringify(record)).join('\n')
}

const patchOnlyText = patchOnlySessionText()
const patchOnlyReplay = buildReplay(parseCodexTranscript(patchOnlyText, 'patch-only-session'))
const patchOnlyStep = patchOnlyReplay.steps.find(
  (step) => step.event.kind === 'tool' && (step.event.patchChanges?.length ?? 0) > 0,
)
const patchOnlyFinal = patchOnlyReplay.steps.findLast(
  (step) => step.event.kind === 'assistant_message',
)

if (!patchOnlyStep || !patchOnlyFinal) {
  throw new Error('patch-only codex session is missing expected steps')
}

async function installPatchOnlySessionMock(page: Page): Promise<void> {
  await page.addInitScript(
    ({ session, text }: { session: typeof PATCH_ONLY_SESSION; text: string }) => {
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
    { session: PATCH_ONLY_SESSION, text: patchOnlyText },
  )
}

async function seekToEnd(page: Page): Promise<void> {
  const max = await page
    .getByTestId('scrubber')
    .evaluate((element) => Number((element as HTMLInputElement).max))
  await seek(page, max)
}

test('keeps a patch-only codex session from opening an empty editor', async ({ page }) => {
  await installPatchOnlySessionMock(page)
  await page.goto('/')
  await page.getByTestId('open-sessions').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор сессии' })
  await dialog.getByText(PATCH_ONLY_SESSION.title).click()
  await expect(page.getByTestId('session-title')).toHaveText(PATCH_ONLY_SESSION.title)

  if ((await page.getByTestId('play-toggle').textContent()) !== '▶') {
    await page.getByTestId('play-toggle').click()
  }
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, patchOnlyStep.startMs)
  await expect(page.getByTestId('code-path')).toHaveText(PATCH_ONLY_FILE)
  await expect(page.getByTestId('diff-view')).toContainText('+// apply weekly news contact')
  await expect(page.getByText('только diff')).toBeVisible()

  await seekToEnd(page)
  await expect(page.getByTestId('code-path')).toHaveText('Файл не выбран')
  await expect(page.locator('.cm-content')).toHaveCount(0)
  await expect(page.getByText('0 строк')).toHaveCount(0)

  const patchFile = fileItem(page, PATCH_ONLY_FILE)
  await expect(patchFile).toHaveCount(1)
  await patchFile.click()
  await expect(page.getByTestId('code-path')).toHaveText(PATCH_ONLY_FILE)
  await expect(page.getByTestId('content-unavailable')).toBeVisible()
  await expect(page.getByText('0 строк')).toHaveCount(0)
  await expect(page.getByTestId('view-after')).toHaveCount(0)
})
