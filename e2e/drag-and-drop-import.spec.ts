import { expect, test, type Page } from '@playwright/test'

interface DroppedFile {
  name: string
  content: string
  type?: string
}

function codexRollout(): string {
  return [
    {
      timestamp: '2026-01-01T00:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'codex-drop', cwd: 'C:\\work\\dropped' },
    },
    {
      timestamp: '2026-01-01T00:00:01.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Перетащенная сессия Codex' }],
      },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
}

function claudeTranscript(): string {
  return [
    {
      type: 'user',
      uuid: 'user-1',
      parentUuid: null,
      sessionId: 'claude-drop',
      timestamp: '2026-01-01T00:00:00.000Z',
      message: { role: 'user', content: [{ type: 'text', text: 'Перетащенная сессия Claude' }] },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
}

function genericSession(): string {
  return JSON.stringify({
    version: 1,
    id: 'generic-drop',
    source: 'generic',
    title: 'Перетащенная сессия JSON',
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_700_000_000_000, text: 'Привет' },
      {
        kind: 'assistant_message',
        id: 'e2',
        ts: 1_700_000_001_000,
        text: 'Готово',
      },
    ],
  })
}

async function transferFor(page: Page, file: DroppedFile) {
  return page.evaluateHandle((payload: DroppedFile) => {
    const transfer = new DataTransfer()
    transfer.items.add(
      new File([payload.content], payload.name, {
        type: payload.type ?? 'application/json',
      }),
    )
    return transfer
  }, file)
}

async function dropFile(page: Page, file: DroppedFile) {
  const dataTransfer = await transferFor(page, file)
  await page.dispatchEvent('body', 'dragenter', { dataTransfer })
  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
  await dataTransfer.dispose()
}

test('opens a Codex rollout dropped onto the window', async ({ page }) => {
  await page.goto('/')

  const dataTransfer = await transferFor(page, {
    name: 'rollout-2026-01-01.jsonl',
    content: codexRollout(),
    type: 'application/x-ndjson',
  })
  await page.dispatchEvent('body', 'dragenter', { dataTransfer })
  await expect(page.getByTestId('session-drop-zone')).toBeVisible()
  await expect(page.getByTestId('session-drop-zone')).toContainText('Отпустите файл')

  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
  await dataTransfer.dispose()

  await expect(page.getByTestId('session-drop-zone')).toHaveCount(0)
  await expect(page.getByTestId('session-title')).toHaveText('Перетащенная сессия Codex')
  await expect(page.locator('.session-source')).toContainText('codex')
  await expect(page.getByTestId('loading-badge')).toHaveCount(0)
  await expect(page.getByTestId('load-error')).toHaveCount(0)
})

test('detects Claude Code and session.v1 by content', async ({ page }) => {
  await page.goto('/')

  await dropFile(page, {
    name: 'transcript.ndjson',
    content: claudeTranscript(),
    type: 'application/x-ndjson',
  })
  await expect(page.getByTestId('session-title')).toHaveText('Перетащенная сессия Claude')
  await expect(page.locator('.session-source')).toContainText('claude')

  await dropFile(page, {
    name: 'session.json',
    content: genericSession(),
  })
  await expect(page.getByTestId('session-title')).toHaveText('Перетащенная сессия JSON')
  await expect(page.locator('.session-source')).toContainText('generic')
})

test('keeps the open session when the dropped file is unsupported', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Запустить демо' }).click()
  await expect(page.getByTestId('session-title')).toHaveText(
    'Demo: add configurable step to Counter',
  )

  await dropFile(page, { name: 'notes.txt', content: codexRollout() })
  await expect(page.getByTestId('load-error')).toContainText('только .json, .jsonl и .ndjson')

  await dropFile(page, { name: 'broken.jsonl', content: 'not json\n{', type: 'application/x-ndjson' })
  await expect(page.getByTestId('load-error')).toContainText('Файл повреждён')

  await dropFile(page, {
    name: 'unknown.json',
    content: JSON.stringify({ hello: 'world' }),
  })
  await expect(page.getByTestId('load-error')).toContainText('формат не распознан')

  await expect(page.getByTestId('session-title')).toHaveText(
    'Demo: add configurable step to Counter',
  )
})
