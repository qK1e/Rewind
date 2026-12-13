import { expect, test, type Page } from '@playwright/test'
import { createDemoSession } from '../src/core/demo/demoSession'
import { buildReplay } from '../src/core/engine/replay'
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

test('получатель открывает ссылку и оставляет комментарий', async ({ browser }) => {
  const response = await fetch(`${SHARE_ORIGIN}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: buildSharePayload(demo), ttlDays: 7 }),
  })
  if (!response.ok) throw new Error(`publish failed: ${response.status}`)
  const share = (await response.json()) as { url: string }

  const viewerContext = await browser.newContext()
  const viewer = await viewerContext.newPage()
  try {
    await viewer.goto(share.url)
    await expect(viewer.getByTestId('session-title')).toContainText('Demo', { timeout: 30_000 })
    await expect(viewer.getByTestId('comments-count')).toHaveText('0')
    await expect(viewer.getByTestId('comments-toggle')).toBeVisible()

    // Комментарий к шагу с необязательным именем.
    await viewer.getByTestId('step-comment-thread').first().getByTestId('comment-add').click()
    await viewer.getByTestId('comment-author-input').first().fill('Тестировщик')
    await viewer.getByTestId('comment-input').first().fill('Проверить первый шаг')
    await viewer.getByTestId('comment-save').first().click()
    await expect(viewer.getByTestId('comments-count')).toHaveText('1')
    await expect(viewer.getByTestId('step-comment-badge').first()).toContainText('1')
    await expect(viewer.getByText('Проверить первый шаг')).toBeVisible()
    await expect(viewer.getByTestId('comment-author').first()).toContainText('Тестировщик')

    // Заметки автора остаются только для чтения, комментарий не становится заметкой.
    await expect(viewer.getByTestId('note-add')).toHaveCount(0)
    await expect(viewer.getByTestId('note-delete')).toHaveCount(0)

    // Комментарий к изменению файла.
    await seek(viewer, firstWrite.startMs)
    await expect(viewer.getByTestId('code-path')).toHaveText('src/Counter.tsx')
    const changeThread = viewer.getByTestId('change-comment-thread')
    await changeThread.getByTestId('comment-add').click()
    await changeThread.getByTestId('comment-input').fill('Тут поправить')
    await changeThread.getByTestId('comment-save').click()
    await expect(viewer.getByTestId('comments-count')).toHaveText('2')
    await expect(viewer.getByTestId('file-comment-badge')).toContainText('1')

    // Комментарии хранятся на сервере и переживают перезагрузку.
    await viewer.reload()
    await expect(viewer.getByTestId('session-title')).toContainText('Demo', { timeout: 30_000 })
    await expect(viewer.getByTestId('comments-count')).toHaveText('2')

    // Просмотр не пишет комментарии в локальное хранилище получателя.
    expect(await viewer.evaluate(() => window.localStorage.length)).toBe(0)
  } finally {
    await viewerContext.close()
  }
})

test('комментарий из увеличенного окна блока', async ({ browser }) => {
  const response = await fetch(`${SHARE_ORIGIN}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: buildSharePayload(demo), ttlDays: 7 }),
  })
  if (!response.ok) throw new Error(`publish failed: ${response.status}`)
  const share = (await response.json()) as { url: string }

  const viewerContext = await browser.newContext()
  const viewer = await viewerContext.newPage()
  try {
    await viewer.goto(share.url)
    await expect(viewer.getByTestId('session-title')).toContainText('Demo', { timeout: 30_000 })

    await viewer.getByTestId('block-expand').first().click()
    await expect(viewer.getByTestId('block-focus-dialog')).toBeVisible()

    const thread = viewer.getByTestId('focus-comment-thread')
    await thread.getByTestId('comment-add').click()
    await thread.getByTestId('comment-author-input').fill('Из фокуса')
    await thread.getByTestId('comment-input').fill('Комментарий из большого окна')
    await thread.getByTestId('comment-save').click()
    await expect(viewer.getByTestId('comments-count')).toHaveText('1')

    await viewer.getByTestId('block-focus-close').click()
    await expect(viewer.getByTestId('block-focus-dialog')).toHaveCount(0)
    await expect(viewer.getByTestId('step-comment-badge').first()).toContainText('1')
    await expect(viewer.getByText('Комментарий из большого окна')).toBeVisible()
    await expect(viewer.getByTestId('comment-author').first()).toContainText('Из фокуса')
  } finally {
    await viewerContext.close()
  }
})
