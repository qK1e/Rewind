import { expect, test, type Page } from '@playwright/test'
import type { Session } from '../src/core/model'
import { buildSharePayload } from '../src/core/share/payload'

const SHARE_ORIGIN =
  process.env.REWIND_E2E_SHARE_ORIGIN ??
  `http://127.0.0.1:${process.env.REWIND_E2E_SHARE_PORT ?? 8088}`

const TITLE = 'Session with model switches'
const MODEL_CHAIN = 'gpt-6.2-sol → gpt-6.2-luna'

/** Сессия с двумя моделями: старт на sol, переключение на luna перед четвёртым шагом. */
function multiModelSession(): Session {
  return {
    version: 1,
    id: 'model-switch-e2e',
    source: 'generic',
    title: TITLE,
    directory: 'C:/work/project',
    createdAt: 1_000,
    updatedAt: 4_500,
    model: { id: 'gpt-6.2-luna', provider: 'openai' },
    models: [
      { id: 'gpt-6.2-sol', provider: 'openai' },
      { id: 'gpt-6.2-luna', provider: 'openai' },
    ],
    modelSwitches: [{ ts: 3_000, model: { id: 'gpt-6.2-luna', provider: 'openai' } }],
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_000, text: 'Первый шаг' },
      { kind: 'assistant_message', id: 'e2', ts: 2_000, text: 'Ответ на модели sol' },
      {
        kind: 'tool',
        id: 'e3',
        ts: 2_500,
        callId: 'call-a',
        status: 'completed',
        tool: { name: 'write_file', path: 'src/a.ts', content: 'export const a = 1\n' },
      },
      { kind: 'user_message', id: 'e4', ts: 3_000, text: 'Второй шаг' },
      { kind: 'assistant_message', id: 'e5', ts: 4_000, text: 'Ответ на модели luna' },
      {
        kind: 'tool',
        id: 'e6',
        ts: 4_500,
        callId: 'call-b',
        status: 'completed',
        tool: { name: 'write_file', path: 'src/b.ts', content: 'export const b = 2\n' },
      },
    ],
  }
}

async function seekToEnd(page: Page) {
  const scrubber = page.getByTestId('scrubber')
  const max = await scrubber.evaluate((element) => Number((element as HTMLInputElement).max))
  await scrubber.evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, max)
}

async function markerInRow(page: Page, stepIndex: number) {
  return page
    .locator('.chat-row')
    .filter({ has: page.locator(`[data-step-index="${stepIndex}"]`) })
    .getByTestId('model-switch')
}

async function dropSession(page: Page, session: Session) {
  const content = JSON.stringify(session)
  const dataTransfer = await page.evaluateHandle((payload: string) => {
    const transfer = new DataTransfer()
    transfer.items.add(
      new File([payload], 'model-switch.json', { type: 'application/json' }),
    )
    return transfer
  }, content)
  await page.dispatchEvent('body', 'dragenter', { dataTransfer })
  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
  await dataTransfer.dispose()
}

test('shows the start model and switch markers after importing session.v1', async ({ page }) => {
  await page.goto('/')
  await dropSession(page, multiModelSession())

  await expect(page.getByTestId('session-title')).toHaveText(TITLE)
  await expect(page.getByTestId('load-error')).toHaveCount(0)

  await seekToEnd(page)

  // Метка — не шаг: строк ровно столько же, сколько событий.
  await expect(page.locator('[data-testid="chat-scroll"] [data-step-index]')).toHaveCount(6)
  await expect(page.getByTestId('model-switch')).toHaveCount(2)

  // Исходная модель — в самом начале ленты, смена — перед первой моделью luna.
  await expect(await markerInRow(page, 0)).toContainText('→ gpt-6.2-sol')
  await expect(await markerInRow(page, 3)).toContainText('→ gpt-6.2-luna')

  // Цепочка моделей в шапке и полный список в подсказке.
  await expect(page.locator('.session-model')).toContainText(MODEL_CHAIN)
  await expect(page.locator('.session-model')).toHaveAttribute(
    'title',
    'gpt-6.2-sol (openai)\ngpt-6.2-luna (openai)',
  )
})

test('keeps the model markers in the edits-only mode', async ({ page }) => {
  await page.goto('/')
  await dropSession(page, multiModelSession())
  await expect(page.getByTestId('session-title')).toHaveText(TITLE)

  await page.getByTestId('focus-edits').click()
  await expect(page.getByTestId('focus-edits')).toHaveClass(/is-active/)
  await seekToEnd(page)

  // В режиме правок строки — только шаги с изменениями файлов (a.ts и b.ts).
  await expect(page.locator('[data-testid="chat-scroll"] [data-step-index]')).toHaveCount(2)
  await expect(page.getByTestId('model-switch')).toHaveCount(2)
  await expect(await markerInRow(page, 2)).toContainText('→ gpt-6.2-sol')
  await expect(await markerInRow(page, 5)).toContainText('→ gpt-6.2-luna')
})

test('opens the session models overview from the header', async ({ page }) => {
  await page.goto('/')
  await dropSession(page, multiModelSession())
  await expect(page.getByTestId('session-title')).toHaveText(TITLE)

  await page.getByTestId('models-toggle').click()
  await expect(page.getByTestId('models-dialog')).toBeVisible()
  await expect(page.getByTestId('models-entry')).toHaveCount(2)

  const first = page.getByTestId('models-entry').first()
  await expect(first).toContainText('gpt-6.2-sol')
  await expect(page.getByTestId('models-entry-metrics').first()).toContainText('3 шага')
  await expect(page.getByTestId('models-entry').nth(1)).toContainText('gpt-6.2-luna')

  // Клик по сегменту переводит плеер к его первому шагу и закрывает обзор.
  await page.getByTestId('models-entry').nth(1).click()
  await expect(page.getByTestId('models-dialog')).toHaveCount(0)
  await expect(page.locator('[data-step-index].is-active')).toHaveAttribute('data-step-index', '3')
})

test('shows the model markers in a published link', async ({ browser }) => {
  const response = await fetch(`${SHARE_ORIGIN}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: buildSharePayload(multiModelSession()), ttlDays: 7 }),
  })
  if (!response.ok) throw new Error(`publish failed: ${response.status}`)
  const share = (await response.json()) as { url: string }

  const viewerContext = await browser.newContext()
  const viewer = await viewerContext.newPage()
  try {
    await viewer.goto(share.url)
    await expect(viewer.getByTestId('session-title')).toContainText(TITLE, {
      timeout: 30_000,
    })

    await seekToEnd(viewer)
    await expect(viewer.getByTestId('model-switch')).toHaveCount(2)
    await expect(await markerInRow(viewer, 0)).toContainText('→ gpt-6.2-sol')
    await expect(await markerInRow(viewer, 3)).toContainText('→ gpt-6.2-luna')
  } finally {
    await viewerContext.close()
  }
})
