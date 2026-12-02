import { expect, $ } from '@wdio/globals'
import {
  changeStepForward,
  fileItem,
  openSessionByTitle,
  pausePlayback,
  reloadApp,
  testId,
} from './support/session.mjs'
import { seedWorkspace } from './fixtures/workspace.mjs'

describe('Desktop E2E: реконструкция файлов', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('берёт after-контент из реального snapshot-репозитория (v1)', async () => {
    await openSessionByTitle(workspace.opencode.v1.title)
    await pausePlayback()
    await changeStepForward(1)

    await expect($(testId('code-path'))).toHaveText(workspace.opencode.v1.file)
    await expect(fileItem(workspace.opencode.v1.file)).toBeDisplayed()
    await expect($('.cm-content')).toHaveText(/export const value = 2/, { wait: 20_000 })

    await $(testId('view-diff')).click()
    await expect($(testId('diff-view'))).toHaveText(/-export const value = 1/)
    await expect($(testId('diff-view'))).toHaveText(/\+export const value = 2/)

    await $(testId('view-before')).click()
    await expect($('.cm-content')).toHaveText(/export const value = 1/)
    await expect($('.cm-content')).not.toHaveText(/export const value = 2/)

    await $(testId('view-after')).click()
    await expect($('.cm-content')).toHaveText(/export const value = 2/)
  })

  it('строит дельты v2 через opencode_snapshot_deltas', async () => {
    await openSessionByTitle(workspace.opencode.v2.title)
    await pausePlayback()
    await changeStepForward(1)

    await expect($(testId('code-path'))).toHaveText(workspace.opencode.v2.file)
    await expect($('.cm-content')).toHaveText(/export const value = 3/, { wait: 20_000 })
    await expect($(testId('diff-view'))).not.toBeExisting()

    await $(testId('view-diff')).click()
    await expect($(testId('diff-view'))).toHaveText(/-export const value = 2/)
    await expect($(testId('diff-view'))).toHaveText(/\+export const value = 3/)
  })

  it('восстанавливает файл Codex по apply_patch', async () => {
    const codexFile = `${workspace.projectA}/src/codex.ts`
    await openSessionByTitle(workspace.codex.title)
    await pausePlayback()
    await changeStepForward(1)

    await expect($(testId('code-path'))).toHaveText(codexFile)
    await expect(fileItem(codexFile)).toBeDisplayed()
    await expect($('.cm-content')).toHaveText(/export const codex = true/, { wait: 20_000 })

    await $(testId('view-diff')).click()
    await expect($(testId('diff-view'))).toHaveText(/\+export const codex = true/)
  })
})
