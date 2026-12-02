import { expect, $, $$ } from '@wdio/globals'
import {
  disableLive,
  enableLive,
  openSessionByTitle,
  pausePlayback,
  reloadApp,
  stepPosition,
  testId,
} from './support/session.mjs'
import { seedWorkspace } from './fixtures/workspace.mjs'
import {
  appendOpencodeUserMessage,
  readOpencodeSessionUpdated,
} from './fixtures/opencodeDb.mjs'

describe('Desktop E2E: live-режим opencode', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('дочитывает новые строки SQLite, не сбрасывая позицию', async () => {
    await openSessionByTitle(workspace.opencode.v2.title)
    await pausePlayback()
    await enableLive()

    const before = await stepPosition()
    const [currentBefore, totalBefore] = before.split('/')

    const updated = readOpencodeSessionUpdated(workspace.dbPath, workspace.opencode.v2.id)
    appendOpencodeUserMessage(workspace.dbPath, {
      sessionId: workspace.opencode.v2.id,
      id: 'live-opencode-user-1',
      text: 'Живой шаг opencode',
      timeCreated: updated + 1_000,
    })

    await expect($(testId('live-new-steps'))).toHaveText('+1', { wait: 20_000 })

    const after = await stepPosition()
    const [currentAfter, totalAfter] = after.split('/')
    expect(Number(totalAfter)).toBe(Number(totalBefore) + 1)
    expect(Number(currentAfter)).toBe(Number(currentBefore))

    await $(testId('live-new-steps')).click()
    const bubbles = await $$('.bubble.user')
    await expect(bubbles[bubbles.length - 1]).toHaveText(/Живой шаг opencode/)

    await disableLive()
    await expect($(testId('session-title'))).toHaveText(workspace.opencode.v2.title)
  })
})
