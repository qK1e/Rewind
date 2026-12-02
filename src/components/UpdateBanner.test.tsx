// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppUpdateState } from '../hooks/useAppUpdate'
import { UpdateBanner } from './UpdateBanner'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

function fakeState(overrides: Partial<AppUpdateState> = {}): AppUpdateState {
  return {
    status: 'available',
    version: '0.2.0',
    notes: null,
    progress: null,
    error: null,
    install: vi.fn(),
    dismiss: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  }
}

function renderBanner(update: AppUpdateState): void {
  act(() => {
    root.render(<UpdateBanner update={update} />)
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('UpdateBanner', () => {
  it('renders nothing while idle or dismissed', () => {
    renderBanner(fakeState({ status: 'idle' }))
    expect(container.querySelector('[data-testid="update-banner"]')).toBeNull()

    renderBanner(fakeState({ status: 'dismissed' }))
    expect(container.querySelector('[data-testid="update-banner"]')).toBeNull()
  })

  it('shows the version and starts installation only on click', () => {
    const update = fakeState()
    renderBanner(update)

    expect(container.textContent).toContain('Доступно обновление v0.2.0')
    expect(update.install).not.toHaveBeenCalled()

    const installButton = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Обновить',
    )
    expect(installButton).not.toBeUndefined()

    act(() => installButton?.click())
    expect(update.install).toHaveBeenCalledTimes(1)
  })

  it('shows release notes on demand without starting installation', () => {
    const update = fakeState({
      notes: '## [0.3.0] - 2026-12-10\n\n### Added\n\n- Новая функция.',
    })
    renderBanner(update)

    const toggle = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Что нового',
    )
    expect(toggle).not.toBeUndefined()

    act(() => toggle?.click())
    expect(container.textContent).toContain('Новая функция.')
    expect(update.install).not.toHaveBeenCalled()

    act(() => toggle?.click())
    expect(container.querySelector('[data-testid="update-notes"]')).toBeNull()
  })

  it('does not render an empty notes block', () => {
    renderBanner(fakeState())

    const toggle = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Что нового',
    )
    expect(toggle).toBeUndefined()
  })

  it('shows download progress and hides actions while downloading', () => {
    renderBanner(fakeState({ status: 'downloading', progress: 42 }))

    expect(container.textContent).toContain('Загрузка… 42%')
    expect(container.querySelectorAll('button')).toHaveLength(0)
    expect(container.querySelector('.update-banner-progress')).not.toBeNull()
  })

  it('shows an error and offers a retry', () => {
    const update = fakeState({ status: 'error', error: 'Нет соединения' })
    renderBanner(update)

    expect(container.textContent).toContain('Нет соединения')

    const retryButton = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Повторить',
    )
    act(() => retryButton?.click())
    expect(update.retry).toHaveBeenCalledTimes(1)
  })

  it('dismisses the notification without installing', () => {
    const update = fakeState()
    renderBanner(update)

    const dismissButton = container.querySelector('[aria-label="Скрыть уведомление"]')
    expect(dismissButton).not.toBeNull()

    act(() => (dismissButton as HTMLButtonElement).click())
    expect(update.dismiss).toHaveBeenCalledTimes(1)
    expect(update.install).not.toHaveBeenCalled()
  })
})
