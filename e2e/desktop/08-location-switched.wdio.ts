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

describe('Desktop E2E: переключение worktree', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('берёт дельты из snapshot-репозитория того worktree, где выполнен шаг', async () => {
    await openSessionByTitle(workspace.opencode.location.title)
    await pausePlayback()

    // Первый шаг — изменение в основном worktree.
    await changeStepForward(1)
    await expect($(testId('code-path'))).toHaveText(workspace.opencode.location.mainFile)
    await expect($('.cm-content')).toHaveText(/export const value = 4/, { wait: 20_000 })

    // Переключение на второй worktree: путь и контент из его репозитория.
    await changeStepForward(1)
    await expect($(testId('code-path'))).toHaveText(
      workspace.opencode.location.worktreeFile,
    )
    await expect(fileItem(workspace.opencode.location.worktreeFile)).toBeDisplayed()
    await expect($('.cm-content')).toHaveText(/export const feature = 'new'/, {
      wait: 20_000,
    })

    // Возврат в основной worktree.
    await changeStepForward(1)
    await expect($(testId('code-path'))).toHaveText(workspace.opencode.location.backFile)
    await expect($('.cm-content')).toHaveText(/export const value = 5/, { wait: 20_000 })
  })
})
