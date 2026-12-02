import { writeFileSync } from 'node:fs'
import { expect, $, $$ } from '@wdio/globals'
import {
  enableLive,
  invokeFromApp,
  openSessionByTitle,
  pausePlayback,
  reloadApp,
  stepPosition,
  testId,
} from './support/session.mjs'
import { seedWorkspace } from './fixtures/workspace.mjs'
import { appendCodexAssistant, rewriteCodexRollout } from './fixtures/codex.mjs'
import { appendClaudeAssistant } from './fixtures/claude.mjs'

describe('Desktop E2E: live-режим текстовых источников', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('дочитывает rollout Codex и останавливается при перезаписи источника', async () => {
    await openSessionByTitle(workspace.codex.title)
    await pausePlayback()
    await enableLive()

    const before = await stepPosition()
    const [, totalBefore] = before.split('/')

    appendCodexAssistant(workspace.codex.path, 'Живой ответ Codex')

    await expect($(testId('live-new-steps'))).toHaveText('+1', { wait: 20_000 })
    const after = await stepPosition()
    expect(Number(after.split('/')[1])).toBe(Number(totalBefore) + 1)

    await $(testId('live-new-steps')).click()
    const bubbles = await $$('.bubble.assistant')
    await expect(bubbles[bubbles.length - 1]).toHaveText(/Живой ответ Codex/)

    const positionBeforeRewrite = await stepPosition()
    rewriteCodexRollout(workspace.codex.path)
    await expect($(testId('live-error'))).toHaveText(/уменьшился/, { wait: 20_000 })
    await expect($(testId('session-title'))).toHaveText(workspace.codex.title)
    await expect($(testId('step-position'))).toHaveText(positionBeforeRewrite)
  })

  it('читает Claude Code по пути и дочитывает хвост реальными live-командами', async () => {
    const path = workspace.claude.path
    const text = await invokeFromApp('load_text_session', { path })
    expect(text).toContain('Desktop Claude session')

    const probe = await invokeFromApp('session_live_probe', { path })
    expect(probe.size).toBeGreaterThan(0)

    appendClaudeAssistant(path, 'Живой ответ Claude')
    const chunk = await invokeFromApp('session_live_read_tail', {
      path,
      offset: probe.size,
    })
    expect(chunk.text).toContain('Живой ответ Claude')
    expect(chunk.offset).toBeGreaterThan(probe.size)

    writeFileSync(path, 'truncated\n')
    let failure = null
    try {
      await invokeFromApp('session_live_read_tail', { path, offset: chunk.offset })
    } catch (error) {
      failure = String(error)
    }
    expect(failure).toContain('source-rewritten')
  })
})
