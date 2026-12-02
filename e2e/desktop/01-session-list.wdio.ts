import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { browser, expect, $ } from '@wdio/globals'
import {
  countRows,
  invokeFromApp,
  openSessionPicker,
  reloadApp,
  testId,
  waitForApp,
} from './support/session.mjs'
import { seedEmptyWorkspace, seedWorkspace, SESSION_TITLES } from './fixtures/workspace.mjs'

describe('Desktop E2E: список сессий', () => {
  beforeEach(async () => {
    seedEmptyWorkspace()
    await reloadApp()
  })

  it('показывает понятное пустое состояние, когда источников нет', async () => {
    const dialog = await openSessionPicker()

    await expect(dialog.$('.session-empty strong')).toHaveText('Локальных сессий нет')
    const actions = await dialog.$$('.session-empty-actions button')
    expect(actions.length).toBe(2)
    await expect(actions[0]).toHaveText('Открыть файл…')
    await expect(actions[1]).toHaveText('Демо')
    await expect($('.error-banner')).not.toBeExisting()
  })

  it('не падает, если источник сессий отсутствует', async () => {
    const workspace = seedEmptyWorkspace()
    rmSync(join(workspace.root, 'opencode', 'opencode.db'), { force: true })
    rmSync(join(workspace.root, 'codex'), { recursive: true, force: true })

    await reloadApp()
    await expect($('.error-banner')).toHaveText(/opencode database not found/, {
      wait: 20_000,
    })

    const dialog = await openSessionPicker()
    await expect(dialog.$('.session-empty strong')).toHaveText('Локальных сессий нет')
    expect(await countRows()).toBe(0)
  })

  it('показывает opencode и Codex сессии, а Claude читается реальной командой по пути', async () => {
    const workspace = seedWorkspace()
    await reloadApp()

    await expect($(testId('open-sessions'))).toHaveText('Сессии (4)', { wait: 20_000 })

    const dialog = await openSessionPicker()
    expect(await countRows()).toBe(4)

    for (const title of [
      SESSION_TITLES.opencodeV1,
      SESSION_TITLES.opencodeV2,
      SESSION_TITLES.opencodeLocation,
      SESSION_TITLES.codex,
    ]) {
      await expect(
        dialog.$(`//button[contains(@class, "session-row")][contains(., "${title}")]`),
      ).toBeDisplayed()
    }

    await expect(dialog.$('.session-modal-subtitle')).toHaveText('4 локальных сессий')
    await browser.keys(['Escape'])
    await expect(dialog).not.toBeDisplayed()

    // Нативный диалог выбора файла нельзя автоматизировать WebDriver'ом,
    // поэтому Claude Code проверяется реальным вызовом `load_text_session`.
    const text = await invokeFromApp('load_text_session', { path: workspace.claude.path })
    expect(text).toContain('Desktop Claude session')
    expect(text).toContain('"tool_use"')
    expect(text).toContain('src/claude.ts')

    await waitForApp()
  })
})
