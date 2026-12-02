import { expect, $ } from '@wdio/globals'
import {
  openSessionByTitle,
  pausePlayback,
  reloadApp,
  seekToEnd,
  stepPosition,
  testId,
} from './support/session.mjs'
import { seedWorkspace } from './fixtures/workspace.mjs'

describe('Desktop E2E: перемотка', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('перематывает таймлайн, останавливается на шагах и восстанавливает ФС', async () => {
    await openSessionByTitle(workspace.opencode.v2.title)
    await pausePlayback()

    const initial = await stepPosition()
    const [initialCurrent, total] = initial.split('/')
    expect(Number(initialCurrent)).toBeGreaterThan(0)
    expect(Number(total)).toBeGreaterThan(1)

    await $(testId('play-toggle')).click()
    await expect($(testId('play-toggle'))).toHaveText('❚❚')
    await $(testId('play-toggle')).click()
    await expect($(testId('play-toggle'))).toHaveText('▶')

    await seekToEnd()
    await expect($(testId('step-position'))).toHaveText(`${total}/${total}`)
    await expect($(testId('code-path'))).toHaveText(workspace.opencode.v2.file)
    await expect($('.cm-content')).toHaveText(/export const value = 3/, { wait: 20_000 })

    await $(testId('step-prev')).click()
    await expect($(testId('step-position'))).not.toHaveText(`${total}/${total}`)
    await expect($(testId('step-next'))).toBeEnabled()
    await $(testId('step-next')).click()
    await expect($(testId('step-position'))).toHaveText(`${total}/${total}`)
  })
})
