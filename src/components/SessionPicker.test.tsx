// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionMeta } from '../core/model'
import { SessionPicker } from './SessionPicker'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function makeSessions(count: number): SessionMeta[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${index + 1}`,
    source: 'codex' as const,
    title: `Session ${index + 1}`,
    directory: 'C:\\work\\project',
    updatedAt: 1_700_000_000_000 + index * 1_000,
  }))
}

interface PickerOptions {
  sessions: SessionMeta[]
  sessionsLoading?: boolean
  favorites?: ReadonlySet<string>
  onRefreshSessions?: () => void
}

function renderPicker(options: PickerOptions): void {
  act(() => {
    root.render(
      <SessionPicker
        sessions={options.sessions}
        isTauri
        loading={false}
        sessionsLoading={options.sessionsLoading ?? false}
        favorites={options.favorites ?? new Set()}
        onToggleFavorite={vi.fn()}
        onDemo={vi.fn()}
        onOpenFile={vi.fn()}
        onSelectSession={vi.fn()}
        onRefreshSessions={options.onRefreshSessions ?? vi.fn()}
      />,
    )
  })
}

function openDialog(): void {
  act(() => {
    container.querySelector<HTMLButtonElement>('[data-testid="open-sessions"]')!.click()
  })
}

function refreshButton(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>('[data-testid="refresh-sessions"]')!
}

function setSearchValue(value: string): void {
  const input = container.querySelector<HTMLInputElement>('.session-search')!
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function codexChip(): HTMLButtonElement {
  const chips = Array.from(container.querySelectorAll<HTMLButtonElement>('.session-chip'))
  return chips.find((chip) => chip.textContent?.trim().startsWith('Codex'))!
}

function listElement(): HTMLDivElement {
  return container.querySelector<HTMLDivElement>('.session-list')!
}

function scrollListTo(top: number): void {
  const list = listElement()
  act(() => {
    list.scrollTop = top
    list.dispatchEvent(new Event('scroll', { bubbles: true }))
  })
}

describe('SessionPicker refresh', () => {
  it('renders an icon-only refresh button with an accessible label and tooltip', () => {
    renderPicker({ sessions: makeSessions(3) })
    openDialog()

    const button = refreshButton()
    expect(button).not.toBeNull()
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Обновить список сессий')
    expect(button.getAttribute('title')).toBe('Обновить список сессий')
    // Содержимым кнопки SHALL быть только иконка.
    expect(button.textContent?.trim()).toBe('⟳')

    const close = container.querySelector<HTMLButtonElement>(
      '.session-modal-header button[aria-label="Закрыть"]',
    )
    expect(close).not.toBeNull()
    // Кнопка обновления стоит в шапке рядом с «Закрыть».
    expect(button.parentElement).toBe(close?.parentElement)
  })

  it('re-reads the list when the refresh button is pressed', () => {
    const onRefreshSessions = vi.fn()
    renderPicker({ sessions: makeSessions(3), onRefreshSessions })
    openDialog()

    act(() => refreshButton().click())
    expect(onRefreshSessions).toHaveBeenCalledTimes(1)
  })

  it('disables the button and keeps the loading indicator while a read is in progress', () => {
    const onRefreshSessions = vi.fn()
    renderPicker({
      sessions: makeSessions(3),
      sessionsLoading: true,
      onRefreshSessions,
    })
    openDialog()

    const button = refreshButton()
    expect(button.disabled).toBe(true)
    expect(container.querySelector('[data-testid="sessions-refreshing"]')).not.toBeNull()

    // Повторное нажатие во время чтения не запускает второе обновление.
    act(() => button.click())
    expect(onRefreshSessions).not.toHaveBeenCalled()
  })

  it('applies refreshed data while keeping search, filters, favorites and scroll', () => {
    const onRefreshSessions = vi.fn()
    const initial = makeSessions(61)
    renderPicker({
      sessions: initial,
      favorites: new Set(['codex:s61']),
      onRefreshSessions,
    })
    openDialog()

    setSearchValue('Session')
    act(() => codexChip().click())
    expect(codexChip().classList.contains('active')).toBe(true)
    scrollListTo(200)

    act(() => refreshButton().click())
    expect(onRefreshSessions).toHaveBeenCalledTimes(1)

    // Идёт чтение: показан индикатор, кнопка недоступна.
    renderPicker({
      sessions: initial,
      sessionsLoading: true,
      favorites: new Set(['codex:s61']),
      onRefreshSessions,
    })
    expect(container.querySelector('[data-testid="sessions-refreshing"]')).not.toBeNull()
    expect(refreshButton().disabled).toBe(true)

    // Чтение завершилось: появилась новая сессия, счётчик обновился.
    renderPicker({
      sessions: makeSessions(62),
      favorites: new Set(['codex:s61']),
      onRefreshSessions,
    })

    expect(container.querySelector('[data-testid="sessions-refreshing"]')).toBeNull()
    expect(refreshButton().disabled).toBe(false)
    expect(container.querySelector('.session-modal-subtitle')?.textContent).toBe(
      '62 локальных сессий',
    )
    expect(container.querySelector('[data-testid="open-sessions"]')?.textContent).toBe(
      'Сессии (62)',
    )
    // Новейшая сессия идёт первой, поэтому новые данные видны сразу.
    expect(container.textContent).toContain('Session 62')

    // Контекст окна сохранён.
    expect(container.querySelector<HTMLInputElement>('.session-search')?.value).toBe('Session')
    expect(codexChip().classList.contains('active')).toBe(true)
    expect(listElement().scrollTop).toBe(200)

    const favoriteRow = Array.from(
      container.querySelectorAll<HTMLElement>('.session-row-wrap'),
    ).find((row) => row.textContent?.includes('Session 61'))
    expect(
      favoriteRow?.querySelector<HTMLButtonElement>('.session-favorite')?.getAttribute('aria-pressed'),
    ).toBe('true')
  })
})
