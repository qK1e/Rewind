// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TransportBar } from './TransportBar'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

function render(overrides: Partial<Parameters<typeof TransportBar>[0]> = {}): void {
  const props = {
    time: 0,
    frontierTime: 0,
    totalMs: 1000,
    playing: false,
    ended: false,
    speed: 1,
    disabled: false,
    stepPosition: { current: 1, total: 5 },
    canPrevStep: false,
    canNextStep: true,
    focusAvailable: true,
    focusActive: false,
    onToggleFocus: vi.fn(),
    searchAvailable: true,
    onOpenSearch: vi.fn(),
    stepMode: false,
    stepAvailable: true,
    onToggleStep: vi.fn(),
    timingMode: 'cinematic' as const,
    timingAvailable: true,
    onTimingMode: vi.fn(),
    onToggle: vi.fn(),
    onRestart: vi.fn(),
    onSeek: vi.fn(),
    onRetroSeek: vi.fn(),
    onSpeed: vi.fn(),
    onPrevStep: vi.fn(),
    onNextStep: vi.fn(),
    liveAvailable: true,
    liveActive: false,
    liveStatus: 'off' as const,
    liveMessage: null,
    newSteps: 0,
    onToggleLive: vi.fn(),
    onSeekToNew: vi.fn(),
    ...overrides,
  }
  act(() => {
    root.render(<TransportBar {...props} />)
  })
}

function group(label: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`)
}

function byTestId(testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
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

describe('TransportBar: группы действий', () => {
  it('разбивает панель на смысловые группы с подписями', () => {
    render()

    expect(group('Воспроизведение')).not.toBeNull()
    expect(group('Навигация по шагам')).not.toBeNull()
    expect(group('Режимы просмотра')).not.toBeNull()
    expect(group('Поиск по сессии')).not.toBeNull()
    expect(group('Живое слежение')).not.toBeNull()
    expect(group('Темп воспроизведения')).not.toBeNull()
    expect(group('Скорость воспроизведения')).not.toBeNull()
  })

  it('держит связанные переключатели в одной группе', () => {
    render()

    const modes = group('Режимы просмотра')
    expect(modes?.contains(byTestId('focus-edits'))).toBe(true)
    expect(modes?.contains(byTestId('step-mode'))).toBe(true)
    expect(modes?.contains(byTestId('search-toggle'))).toBe(false)

    const search = group('Поиск по сессии')
    expect(search?.contains(byTestId('search-toggle'))).toBe(true)

    const speeds = group('Скорость воспроизведения')
    expect(speeds?.contains(byTestId('speed-0.5'))).toBe(true)
    expect(speeds?.contains(byTestId('speed-16'))).toBe(true)
  })

  it('скрывает группу live, когда она недоступна', () => {
    render({ liveVisible: false })
    expect(group('Живое слежение')).toBeNull()
  })
})

describe('TransportBar: доступность', () => {
  it('даёт доступные имена иконочным кнопкам', () => {
    render()

    expect(byTestId('restart')?.getAttribute('aria-label')).toBe('Начать заново')
    expect(byTestId('play-toggle')?.getAttribute('aria-label')).toBe('Воспроизвести')
    expect(byTestId('step-prev')?.getAttribute('aria-label')).toBe('Предыдущий шаг')
    expect(byTestId('step-next')?.getAttribute('aria-label')).toBe('Следующий шаг')
    expect(byTestId('speed-4')?.getAttribute('aria-label')).toBe('Скорость 4×')
  })

  it('меняет подпись play на «Пауза» во время воспроизведения', () => {
    render({ playing: true })
    expect(byTestId('play-toggle')?.getAttribute('aria-label')).toBe('Пауза')
  })

  it('отражает активные состояния через aria-pressed', () => {
    render({ focusActive: true, stepMode: true, liveActive: true, timingMode: 'real', speed: 8 })

    expect(byTestId('focus-edits')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('step-mode')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('live-toggle')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('tempo-real')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('tempo-cinematic')?.getAttribute('aria-pressed')).toBe('false')
    expect(byTestId('speed-8')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('speed-4')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('скрывает декоративные символы от вспомогательных технологий', () => {
    render()
    expect(byTestId('play-toggle')?.querySelector('[aria-hidden="true"]')).not.toBeNull()
    expect(byTestId('step-next')?.querySelector('[aria-hidden="true"]')).not.toBeNull()
  })
})
