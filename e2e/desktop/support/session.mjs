import { browser, expect, $, $$ } from '@wdio/globals'

export const APP_READY_TIMEOUT = 30_000
export const SESSION_LOAD_TIMEOUT = 30_000

export function testId(value) {
  return `[data-testid="${value}"]`
}

export async function waitForApp() {
  await expect($(testId('open-sessions'))).toBeDisplayed({ wait: APP_READY_TIMEOUT })

  // Первый запуск desktop-профиля может показать одноразовый «Что нового».
  const closeWhatsNew = await $(testId('whats-new-close'))
  if (await closeWhatsNew.isExisting()) {
    await closeWhatsNew.click()
    await closeWhatsNew.waitForExist({ reverse: true, timeout: 5_000 })
  }
}

export async function reloadApp() {
  await browser.reloadSession()
  await waitForApp()
}

/** Открывает окно выбора сессии. */
export async function openSessionPicker() {
  await waitForApp()
  await $(testId('open-sessions')).click()
  const dialog = await $('[role="dialog"]')
  await expect(dialog).toBeDisplayed({ wait: 10_000 })
  return dialog
}

function xpathText(value) {
  return `"${value.replace(/"/g, '&quot;')}"`
}

/** Открывает сессию по точному заголовку в списке. */
export async function openSessionByTitle(title) {
  const dialog = await openSessionPicker()
  const row = await $(
    `//button[contains(@class, "session-row")][contains(., ${xpathText(title)})]`,
  )
  await row.waitForDisplayed({ timeout: 20_000 })
  await row.click()
  await expect($(testId('session-title'))).toHaveText(title, { wait: SESSION_LOAD_TIMEOUT })
  await dialog.waitForDisplayed({ reverse: true, timeout: 10_000 }).catch(() => {})
}

/** Ставит воспроизведение на паузу, не завязываясь на начальное состояние. */
export async function pausePlayback() {
  const toggle = await $(testId('play-toggle'))
  if ((await toggle.getText()).includes('❚❚')) {
    await toggle.click()
  }
  await expect(toggle).toHaveText('▶', { wait: 10_000 })
}

export async function seekTo(timeMs) {
  const scrubber = await $(testId('scrubber'))
  await browser.execute(
    (element, value) => {
      const input = element
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
    scrubber,
    timeMs,
  )
}

export async function seekToEnd() {
  const scrubber = await $(testId('scrubber'))
  const max = await scrubber.getAttribute('max')
  await seekTo(Number(max))
}

export async function stepPosition() {
  return (await $(testId('step-position')).getText()).trim()
}

export async function enableLive() {
  await $(testId('live-toggle')).click()
  await expect($(testId('live-status'))).toHaveText('слежение', { wait: 20_000 })
}

export async function disableLive() {
  await $(testId('live-toggle')).click()
  await expect($(testId('live-status'))).not.toBeExisting({ wait: 10_000 })
}

export async function changeStepForward(times = 1) {
  const next = await $(testId('session-change-next'))
  for (let index = 0; index < times; index += 1) {
    await next.waitForEnabled({ timeout: 10_000 })
    await next.click()
  }
}

/**
 * Реальный вызов Tauri-команды из webview. Нужен там, где нативный диалог
 * выбора файла нельзя автоматизировать WebDriver'ом (Claude Code по пути).
 */
export async function invokeFromApp(command, args = {}) {
  const result = await browser.execute(
    (name, payload) => {
      const internals = window.__TAURI_INTERNALS__
      const invoke =
        internals && typeof internals.invoke === 'function'
          ? internals.invoke.bind(internals)
          : window.__TAURI__?.core?.invoke?.bind(window.__TAURI__.core)
      if (!invoke) {
        return { ok: false, error: 'Tauri invoke is not available in the webview' }
      }
      return Promise.resolve(invoke(name, payload))
        .then((value) => ({ ok: true, value }))
        .catch((error) => ({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }))
    },
    command,
    args,
  )

  if (!result?.ok) throw new Error(result?.error ?? 'Tauri invoke failed')
  return result.value
}

export async function fileItem(path) {
  return $(`[data-testid="file-item"][data-path="${path}"]`)
}

export async function countRows() {
  return (await $$('.session-row')).length
}
