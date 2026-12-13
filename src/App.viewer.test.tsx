// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from './core/model'
import App from './App'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const sharedMock = vi.hoisted(() => ({
  state: { kind: 'loading' } as unknown,
  retry: () => {},
}))

vi.mock('./hooks/useSharedSession', () => ({
  useSharedSession: () => ({ state: sharedMock.state, retry: sharedMock.retry }),
}))

vi.mock('./components/TerminalPanel', () => ({
  TerminalPanel: () => null,
}))

const SESSION: Session = {
  version: 1,
  id: 'demo',
  source: 'codex',
  title: 'Shared demo',
  directory: 'shop',
  events: [],
}

const READY = {
  kind: 'ready',
  expiresAt: '2026-12-09T00:00:00.000Z',
  prepared: {
    session: SESSION,
    replay: {
      session: SESSION,
      steps: [],
      totalMs: 0,
      snapshots: [{ at: 0, files: new Map() }],
      finalFiles: new Map(),
    },
  },
}

let container: HTMLDivElement
let root: Root

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function render(): void {
  act(() => {
    root.render(<App shareId={'a'.repeat(22)} />)
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  window.localStorage.clear()
  sharedMock.state = READY
  sharedMock.retry = vi.fn()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('App в режиме просмотра ссылки', () => {
  it('показывает только плеер, метаданные и срок ссылки', async () => {
    render()
    await flush()

    expect(container.querySelector('[data-testid="session-title"]')?.textContent).toBe(
      'Shared demo',
    )
    expect(container.querySelector('[data-testid="share-viewer-expiry"]')?.textContent).toContain(
      '2026',
    )

    expect(container.querySelector('.session-picker')).toBeNull()
    expect(container.querySelector('[data-testid="share-session"]')).toBeNull()
    expect(container.querySelector('[data-testid="export-session"]')).toBeNull()
    expect(container.querySelector('[data-testid="live-toggle"]')).toBeNull()
    expect(container.querySelector('.session-heading-favorite')).toBeNull()
    expect(container.querySelector('.update-banner')).toBeNull()
    expect(container.querySelector('.onboarding')).toBeNull()
  })

  it('группирует действия шапки и оставляет в просмотре только допустимые', async () => {
    render()
    await flush()

    const actions = container.querySelector<HTMLElement>(
      '.app-header [role="group"][aria-label="Действия с сессией"]',
    )
    expect(actions).not.toBeNull()
    expect(
      container.querySelector('.app-header [role="group"][aria-label="Состояние сессии"]'),
    ).not.toBeNull()
    expect(container.querySelector('.app-header .header-main')).not.toBeNull()

    // В просмотре из действий с сессией доступны только заметки (только чтение).
    expect(actions?.querySelector('[data-testid="notes-toggle"]')).not.toBeNull()
    expect(actions?.querySelector('[data-testid="share-session"]')).toBeNull()
    expect(actions?.querySelector('[data-testid="export-session"]')).toBeNull()
  })

  it('не пишет в localStorage получателя', async () => {
    render()
    await flush()

    expect(window.localStorage.length).toBe(0)
  })

  it('показывает загрузку до готовности сессии', async () => {
    sharedMock.state = { kind: 'loading' }
    render()

    expect(container.querySelector('[data-testid="share-viewer-loading"]')).not.toBeNull()
  })

  it('показывает сетевую ошибку и повторяет запрос', async () => {
    sharedMock.state = { kind: 'network', message: 'Сервер недоступен' }
    render()

    expect(container.querySelector('[data-testid="share-viewer-network"]')).not.toBeNull()
    act(() =>
      container.querySelector<HTMLButtonElement>('[data-testid="share-viewer-retry"]')!.click(),
    )
    expect(sharedMock.retry).toHaveBeenCalledTimes(1)
  })
})
