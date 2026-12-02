import { expect, test, type Page } from '@playwright/test'
import { createClaudeDemoSession } from '../src/core/demo/claudeDemo'
import { buildReplay } from '../src/core/engine/replay'

const replay = buildReplay(createClaudeDemoSession())

function stepIndex(callId: string): number {
  const index = replay.steps.findIndex(
    (step) => step.event.kind === 'tool' && step.event.callId === callId,
  )
  if (index < 0) throw new Error(`Claude demo is missing step ${callId}`)
  return index
}

const readIndex = stepIndex('cd-read')
const editIndex = stepIndex('cd-edit')
const multiIndex = stepIndex('cd-multi')
const writeIndex = stepIndex('cd-write')
const rmIndex = stepIndex('cd-rm')
const notebookIndex = stepIndex('cd-notebook')
const rmLegacyIndex = stepIndex('cd-rm-legacy')
const cpIndex = stepIndex('cd-cp')
const sedIndex = stepIndex('cd-sed')
const restoreIndex = stepIndex('cd-restore')

const read = replay.steps[readIndex]
const edit = replay.steps[editIndex]
const multi = replay.steps[multiIndex]
const write = replay.steps[writeIndex]
const rm = replay.steps[rmIndex]
const notebook = replay.steps[notebookIndex]
const rmLegacy = replay.steps[rmLegacyIndex]
const cp = replay.steps[cpIndex]
const sed = replay.steps[sedIndex]
const restore = replay.steps[restoreIndex]

const counterPath = 'C:/work/claude-demo/src/Counter.tsx'
const testPath = 'C:/work/claude-demo/src/Counter.test.tsx'
const snapshotPath = 'C:/work/claude-demo/src/Counter.snapshot.tsx'
const notebookPath = 'C:/work/claude-demo/notebooks/analysis.ipynb'
const copyPath = 'C:/work/claude-demo/src/CounterCopy.tsx'
const legacyCounterPath = 'C:/work/claude-demo/src/legacy/Counter.legacy.tsx'
const legacyConfigPath = 'C:/work/claude-demo/src/legacy/config.ts'

function fileItem(page: Page, path: string) {
  return page.locator(`[data-testid="file-item"][data-path="${path}"]`)
}

async function seek(page: Page, timeMs: number) {
  await page.getByTestId('scrubber').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, timeMs)
}

async function loadClaudeDemoPaused(page: Page) {
  await page.goto('/?demo=claude')
  await expect(page.getByTestId('session-title')).toContainText('configurable step', {
    timeout: 20_000,
  })
  await page.getByTestId('play-toggle').click()
  await expect(page.getByTestId('play-toggle')).toHaveText('▶')
}

test('starts the Claude demo from onboarding', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('load-claude-demo').click()
  await expect(page.getByTestId('session-title')).toContainText('configurable step')
})

test('seeds the file from a full Read', async ({ page }) => {  await loadClaudeDemoPaused(page)
  await seek(page, read.startMs)

  await expect(page.getByTestId('code-path')).toHaveText(counterPath)
  await expect(page.locator('.cm-content')).toContainText('export function Counter()')
  await expect(fileItem(page, counterPath)).toHaveCount(1)
  await expect(page.locator('.status.conflict')).toHaveCount(0)
})

test('shows Edit and MultiEdit changes without conflicts', async ({ page }) => {
  await loadClaudeDemoPaused(page)

  await seek(page, edit.startMs)
  await expect(page.getByTestId('code-path')).toHaveText(counterPath)
  await expect(page.getByTestId('file-change-position')).toHaveText('1/2')
  await expect(page.getByTestId('session-change-position')).toHaveText('1/11')
  await expect(page.locator('.cm-content')).toContainText('interface CounterProps')
  await expect(page.locator('.status.conflict')).toHaveCount(0)

  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('diff-view')).toContainText('-export function Counter() {')
  await expect(page.getByTestId('diff-view')).toContainText('+interface CounterProps {')

  await page.getByTestId('view-before').click()
  await expect(page.locator('.cm-content')).not.toContainText('interface CounterProps')
  await page.getByTestId('view-after').click()

  await seek(page, multi.startMs)
  await expect(page.getByTestId('file-change-position')).toHaveText('2/2')
  await expect(page.getByTestId('session-change-position')).toHaveText('2/11')
  await expect(page.locator('.cm-content')).toContainText('setCount((value) => value + step)')
  await expect(page.locator('.cm-content')).toContainText('Count is {count} (step {step})')
  await expect(page.locator('.status.conflict')).toHaveCount(0)

  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('diff-view')).toContainText(
    '-  return <button onClick={() => setCount(count + 1)}',
  )
  await expect(page.getByTestId('diff-view')).toContainText(
    '+  return <button onClick={() => setCount((value) => value + step)}',
  )
})

test('shows the file created by Write', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, write.startMs)

  await expect(page.getByTestId('code-path')).toHaveText(testPath)
  await expect(page.getByTestId('file-change-position')).toHaveText('1/1')
  await expect(page.getByTestId('session-change-position')).toHaveText('3/11')
  await expect(page.locator('.cm-content')).toContainText('render(<Counter step={2} />)')
  await expect(fileItem(page, testPath)).toHaveCount(1)
  await expect(page.locator('.status.conflict')).toHaveCount(0)
})

test('removes a file deleted from Bash', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, rm.startMs)

  await expect(page.getByTestId('code-path')).toHaveText(snapshotPath)
  await expect(fileItem(page, snapshotPath)).toHaveCount(0)
  await expect(page.getByTestId('file-change-position')).toHaveText('1/2')
  await expect(page.getByTestId('session-change-position')).toHaveText('4/11')
  await expect(page.locator('.status.conflict')).toHaveCount(0)

  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('diff-view')).toContainText('-export const counterSnapshot')
})

test('shows a NotebookEdit cell diff', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, notebook.startMs)

  const card = page.locator('.tool-card', { hasText: notebookPath })
  await expect(card).toContainText('notebook')
  await expect(card).toContainText('cell cell-analysis')
  await expect(card).toContainText('replace')
  await expect(card.locator('.tool-cell-diff')).toContainText('-Uses a fixed increment.')
  await expect(card.locator('.tool-cell-diff')).toContainText('+The step prop doubles increments.')
  await expect(page.getByTestId('session-change-position')).toHaveText('5/11')
})

test('removes the legacy directory recursively', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, rmLegacy.startMs)

  await expect(page.getByTestId('session-change-position')).toHaveText('8/11')
  await expect(page.getByTestId('file-change-position')).toHaveText('2/2')
  await expect(fileItem(page, legacyCounterPath)).toHaveCount(0)
  await expect(fileItem(page, legacyConfigPath)).toHaveCount(0)
  await expect(page.locator('.status.conflict')).toHaveCount(0)
})

test('copies and renames the component with cp and sed', async ({ page }) => {
  await loadClaudeDemoPaused(page)

  await seek(page, cp.startMs)
  await expect(page.getByTestId('code-path')).toHaveText(copyPath)
  await expect(page.getByTestId('file-change-position')).toHaveText('1/2')
  await expect(page.getByTestId('session-change-position')).toHaveText('9/11')
  await expect(fileItem(page, copyPath)).toHaveCount(1)
  await expect(page.locator('.cm-content')).toContainText('export function Counter(')
  await expect(page.locator('.status.conflict')).toHaveCount(0)

  await seek(page, sed.startMs)
  await expect(page.getByTestId('code-path')).toHaveText(copyPath)
  await expect(page.getByTestId('session-change-position')).toHaveText('10/11')
  await expect(page.locator('.cm-content')).toContainText(
    'export function CounterCopy({ step = 1 }: CounterCopyProps)',
  )
  await expect(page.locator('.cm-content')).not.toContainText('export function Counter(')
  await expect(page.locator('.status.conflict')).toHaveCount(0)

  await page.getByTestId('view-diff').click()
  await expect(page.getByTestId('diff-view')).toContainText(
    '-export function Counter({ step = 1 }: CounterProps)',
  )
  await expect(page.getByTestId('diff-view')).toContainText(
    '+export function CounterCopy({ step = 1 }: CounterCopyProps)',
  )
})

test('restores the deleted snapshot with git restore', async ({ page }) => {
  await loadClaudeDemoPaused(page)
  await seek(page, restore.startMs)

  await expect(page.getByTestId('code-path')).toHaveText(snapshotPath)
  await expect(page.getByTestId('file-change-position')).toHaveText('2/2')
  await expect(page.getByTestId('session-change-position')).toHaveText('11/11')
  await expect(page.locator('.cm-content')).toContainText('export const counterSnapshot')
  await expect(fileItem(page, snapshotPath)).toHaveCount(1)
  await expect(page.locator('.status.conflict')).toHaveCount(0)
})
