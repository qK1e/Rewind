import { expect, test, type Page } from '@playwright/test'
import { createBigWriteDemoSession } from '../src/core/demo/bigWriteDemoSession'
import { buildReplay } from '../src/core/engine/replay'
import { DEFAULT_TIMING } from '../src/core/engine/timing'
import { WRITE_CHUNK_THRESHOLD } from '../src/core/engine/typing'

const replay = buildReplay(createBigWriteDemoSession())
const writeIndex = replay.steps.findIndex(
  (step) => step.event.kind === 'tool' && step.event.tool.name === 'write_file',
)
if (writeIndex < 0) throw new Error('big write demo is missing the write step')
const write = replay.steps[writeIndex]
if (write.event.kind !== 'tool' || write.event.tool.name !== 'write_file') {
  throw new Error('big write step is not a write_file call')
}

const writePath = write.event.tool.path
const content = write.event.tool.content
const expectedLines = content.split('\n').length
const writeEnd = write.startMs + write.durationMs

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function loadBigWritePaused(page: Page) {
  await page.goto('/?demo=big-write')
  await expect(page.getByTestId('session-title')).toContainText('большой write', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

test('caps a large write step regardless of the file size', () => {
  expect(write.durationMs).toBe(DEFAULT_TIMING.writeStepMaxMs)
  expect(content.length).toBeGreaterThan(WRITE_CHUNK_THRESHOLD)
})

test('reveals a large write in portions and shows the whole file at its end', async ({
  page,
}) => {
  await loadBigWritePaused(page)

  await seek(page, write.startMs + write.durationMs / 2)
  await expect(page.getByTestId('code-path')).toHaveText(writePath)
  const meta = page.locator('.code-meta')
  await expect(meta).toContainText('строк')

  const midLines = Number.parseInt((await meta.textContent()) ?? '', 10)
  expect(midLines).toBeGreaterThan(1)
  expect(midLines).toBeLessThan(expectedLines)

  await seek(page, writeEnd - 1)
  await expect(meta).toHaveText(`${expectedLines} строк`)
})

test('shows the state at the beginning of a large write step', async ({ page }) => {
  await loadBigWritePaused(page)

  await seek(page, write.startMs)
  await expect(page.getByTestId('code-path')).toHaveText(writePath)
  await expect(page.locator('.code-meta')).toHaveText('0 строк')
  await expect(page.getByText('печатает…')).toHaveCount(0)
})
