import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
import type { Note, Session } from '../src/core/model'
import { buildSharePayload } from '../src/core/share/payload'

const SHARE_ORIGIN =
  process.env.REWIND_E2E_SHARE_ORIGIN ??
  `http://127.0.0.1:${process.env.REWIND_E2E_SHARE_PORT ?? 8088}`

const demo = createDemoSession()
const replay = buildReplay(demo)
const firstWrite = replay.steps.find(
  (step) =>
    step.event.kind === 'tool' &&
    step.event.tool.name === 'write_file' &&
    step.event.tool.path === 'src/Counter.tsx',
)
if (!firstWrite) throw new Error('demo session is missing the Counter write step')

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function pause(page: Page) {
  const toggle = page.getByTestId('play-toggle')
  if ((await toggle.textContent()) === '❚❚') await toggle.click()
  await expect(toggle).toHaveText('▶')
}

async function addNote(page: Page, thread: string, text: string) {
  await page.getByTestId(thread).getByTestId('note-add').click()
  await page.getByTestId('note-input').fill(text)
  await page.getByTestId('note-save').click()
}

async function addChangeNote(page: Page, text: string) {
  await page.getByTestId('change-note-add').click()
  await page.getByTestId('change-note-thread').getByTestId('note-input').fill(text)
  await page.getByTestId('note-save').click()
}

test('создаёт заметки шага и файла, сохраняет их после перезагрузки и переходит из списка', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await pause(page)

  await addNote(page, 'step-note-thread', 'Проверить сумму в корзине')
  await expect(page.getByTestId('notes-count')).toHaveText('1')
  await expect(page.getByTestId('step-note-badge').first()).toContainText('1')
  await expect(page.getByTestId('timeline-note-marker').first()).toBeVisible()
  await expect(page.getByText('Проверить сумму в корзине')).toBeVisible()
  // Сохранение не запускает воспроизведение.
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  await seek(page, firstWrite.startMs)
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await addChangeNote(page, 'Шаг меняет счётчик')
  await expect(page.getByTestId('notes-count')).toHaveText('2')
  await expect(page.getByTestId('file-note-badge')).toContainText('1')
  await expect(
    page.locator('.file-item[data-path="src/Counter.tsx"] [data-testid="file-note-marker"]'),
  ).toContainText('1')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')

  // Перезагрузка приложения: заметки читаются из локального хранилища.
  await page.reload()
  await expect(page.getByTestId('session-title')).toContainText('Demo', { timeout: 20_000 })
  await expect(page.getByTestId('notes-count')).toHaveText('2')

  // Заметка вне режима «Только правки» показывает целевой шаг и выключает фильтр.
  await pause(page)
  await page.getByTestId('focus-edits').click()
  await expect(page.getByTestId('focus-edits')).toHaveClass(/is-active/)
  await page.getByTestId('notes-toggle').click()
  await page
    .getByTestId('notes-entry')
    .filter({ hasText: 'Шаг 1' })
    .click()
  await expect(page.getByTestId('focus-edits')).not.toHaveClass(/is-active/)
  await expect(page.getByText('Проверить сумму в корзине')).toBeVisible()

  // Список всех заметок ведёт к файлу и не скрывает найденный блок.
  await page.getByTestId('notes-toggle').click()
  await expect(page.getByTestId('notes-dialog')).toBeVisible()
  await expect(page.getByTestId('notes-entry')).toHaveCount(2)
  await page
    .getByTestId('notes-entry')
    .filter({ hasText: 'src/Counter.tsx' })
    .click()
  await expect(page.getByTestId('notes-dialog')).toHaveCount(0)
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.tsx')
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
})

test('показывает заметки опубликованной сессии только для чтения', async ({ browser }) => {
  const noted: Session = {
    ...demo,
    notes: [
      {
        id: 'e2e-step-note',
        target: { kind: 'step', eventId: demo.events[0].id },
        text: 'Заметка из публикации',
        createdAt: 1,
        updatedAt: 1,
      } satisfies Note,
    ],
  }

  const response = await fetch(`${SHARE_ORIGIN}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: buildSharePayload(noted), ttlDays: 7 }),
  })
  if (!response.ok) throw new Error(`publish failed: ${response.status}`)
  const share = (await response.json()) as { url: string }

  const viewerContext = await browser.newContext()
  const viewer = await viewerContext.newPage()
  try {
    await viewer.goto(share.url)
    await expect(viewer.getByTestId('session-title')).toContainText('Demo', {
      timeout: 30_000,
    })
    await expect(viewer.getByTestId('notes-count')).toHaveText('1')
    await expect(viewer.getByTestId('step-note-badge').first()).toContainText('1')
    await expect(viewer.getByText('Заметка из публикации')).toBeVisible()

    await expect(viewer.getByTestId('note-add')).toHaveCount(0)
    await expect(viewer.getByTestId('note-edit')).toHaveCount(0)
    await expect(viewer.getByTestId('note-delete')).toHaveCount(0)
    expect(await viewer.evaluate(() => window.localStorage.length)).toBe(0)
  } finally {
    await viewerContext.close()
  }
})