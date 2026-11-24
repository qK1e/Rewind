import { expect, test, type Page } from '@playwright/test'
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

if (firstWriteIndex < 0 || firstEditIndex < 0 || testWriteIndex < 0) {
  throw new Error('demo session is missing expected file changes')
}

const firstWrite = demoReplay.steps[firstWriteIndex]
const firstEdit = demoReplay.steps[firstEditIndex]
const testWrite = demoReplay.steps[testWriteIndex]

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
  await expect(page.getByTestId('session-change-position')).toHaveText('3/4')
  await expect(page.getByTestId('code-path')).toHaveText('src/Counter.test.tsx')
  await expect(page.locator('.cm-content')).toContainText("describe('Counter'")
})
