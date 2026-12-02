import { expect, $ } from '@wdio/globals'
import {
  changeStepForward,
  openSessionByTitle,
  pausePlayback,
  reloadApp,
  testId,
} from './support/session.mjs'
import { seedWorkspace } from './fixtures/workspace.mjs'

describe('Desktop E2E: снапшоты недоступны', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace({ snapshots: false })
    await reloadApp()
  })

  it('показывает явный fallback по tool-патчам и не падает', async () => {
    await openSessionByTitle(workspace.opencode.v1.title)
    await pausePlayback()

    await expect($(testId('reconstruction-unavailable-badge'))).toBeDisplayed({
      wait: 20_000,
    })
    await expect($(testId('reconstruction-unavailable-badge'))).toHaveText(
      /история изменений недоступна/i,
    )
    await expect($('.error-banner')).not.toBeExisting()
    await expect($(testId('loading-badge'))).not.toBeExisting()

    await changeStepForward(1)
    await expect($(testId('code-path'))).toHaveText(workspace.opencode.v1.file)
    await $(testId('view-diff')).click()
    await expect($(testId('diff-view'))).toHaveText(/\+export const value = 2/)
    await expect($(testId('diff-view'))).toHaveText(/-export const value = 1/)
  })
})
