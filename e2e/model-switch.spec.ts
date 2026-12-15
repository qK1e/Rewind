import { expect, test, type Page } from '@playwright/test'
import type { Session } from '../src/core/model'
import { buildSharePayload } from '../src/core/share/payload'

const SHARE_ORIGIN =
  process.env.REWIND_E2E_SHARE_ORIGIN ??
  `http://127.0.0.1:${process.env.REWIND_E2E_SHARE_PORT ?? 8088}`

const TITLE = 'Session with model switches'
const MODEL_CHAIN = 'gpt-6.2-sol → gpt-6.2-luna'

/** Сессия с двумя моделями: переключение sol → luna перед третьим шагом. */
function multiModelSession(): Session {
  return {
    version: 1,
    id: 'model-switch-e2e',
    source: 'generic',
    title: TITLE,
    directory: 'C:/work/project',
    createdAt: 1_000,
    updatedAt: 4_000,
    model: { id: 'gpt-6.2-luna', provider: 'openai' },
    models: [
      { id: 'gpt-6.2-sol', provider: 'openai' },
      { id: 'gpt-6.2-luna', provider: 'openai' },
    ],
    modelSwitches: [{ ts: 3_000, model: { id: 'gpt-6.2-luna', provider: 'openai' } }],
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_000, text: 'Первый шаг' },
      { kind: 'assistant_message', id: 'e2', ts: 2_000, text: 'Ответ на модели sol' },
      { kind: 'user_message', id: 'e3', ts: 3_000, text: 'Второй шаг' },
      { kind: 'assistant_message', id: 'e4', ts: 4_000, text: 'Ответ на модели luna' },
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

async function expectModelSwitch(page: Page) {
  // Метка — не шаг: строка шага остаётся одна, метка живёт рядом с ней.
  await expect(page.locator('[data-testid="chat-scroll"] [data-step-index]')).toHaveCount(4)

  const marker = page.getByTestId('model-switch')
  await expect(marker).toHaveCount(1)
  await expect(marker).toContainText('→ gpt-6.2-luna')
  await expect(marker).toHaveAttribute('title', 'gpt-6.2-luna (openai)')

  // Переключение привязано к первому шагу новой модели (третий по счёту).
  const switchRow = page
    .locator('.chat-row')
    .filter({ has: page.locator('[data-step-index="2"]') })
  await expect(switchRow.getByTestId('model-switch')).toHaveCount(1)

  // Цепочка моделей в шапке и полный список в подсказке.
  await expect(page.locator('.session-model')).toContainText(MODEL_CHAIN)
  await expect(page.locator('.session-model')).toHaveAttribute(
    'title',
    'gpt-6.2-sol (openai)\ngpt-6.2-luna (openai)',
  )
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

test('draws the model switch marker after importing session.v1', async ({ page }) => {
  await page.goto('/')
  await dropSession(page, multiModelSession())

  await expect(page.getByTestId('session-title')).toHaveText(TITLE)
  await expect(page.getByTestId('load-error')).toHaveCount(0)

  await seekToEnd(page)
  await expectModelSwitch(page)
})

test('draws the model switch marker in a published link', async ({ browser }) => {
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
    await expectModelSwitch(viewer)
  } finally {
    await viewerContext.close()
  }
})
