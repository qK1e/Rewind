import { expect, $, $$ } from '@wdio/globals'
import {
  openSessionByTitle,
  openSessionPicker,
  pausePlayback,
  reloadApp,
  seekToEnd,
  testId,
} from './support/session.mjs'
import { seedWorkspace, SESSION_TITLES } from './fixtures/workspace.mjs'

describe('Desktop E2E: открытие сессии', () => {
  let workspace

  beforeEach(async () => {
    workspace = seedWorkspace()
    await reloadApp()
  })

  it('открывает opencode v2 реальными командами и строит диалог', async () => {
    await openSessionByTitle(SESSION_TITLES.opencodeV2)
    await pausePlayback()
    await seekToEnd()

    await expect($(testId('session-title'))).toHaveText(SESSION_TITLES.opencodeV2)
    const escapedProject = workspace.projectA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    await expect($('.session-source')).toHaveText(new RegExp(`opencode.*${escapedProject}`))
    await expect($(testId('step-position'))).toHaveText(/^\d+\/\d+$/)
    await expect($(testId('scrubber'))).toBeEnabled()

    expect((await $$('.bubble')).length).toBeGreaterThan(0)
    await expect($('.bubble.user')).toHaveText(/Покажи v2 изменение/)
    const assistantBubbles = await $$('.bubble.assistant')
    await expect(assistantBubbles[assistantBubbles.length - 1]).toHaveText(
      /Сейчас обновлю файл/,
    )
  })

  it('открывает Codex-сессию из индекса', async () => {
    await openSessionByTitle(SESSION_TITLES.codex)
    await pausePlayback()
    await seekToEnd()

    await expect($(testId('session-title'))).toHaveText(SESSION_TITLES.codex)
    await expect($('.session-source')).toHaveText(/codex/i)
    await expect($(testId('step-position'))).toHaveText(/^\d+\/\d+$/)
    const codexBubbles = await $$('.bubble.assistant')
    await expect(codexBubbles[codexBubbles.length - 1]).toHaveText(/Второй ответ Codex/)

    // Панель сессий открывается и после загрузки: состояние не сломано.
    await openSessionPicker()
    await expect($('.session-modal-subtitle')).toHaveText(/локальных сессий/)
  })
})
