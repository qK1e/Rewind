// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildReplay } from '../core/engine/replay'
import type { Session } from '../core/model'
import { ChatPanel } from './ChatPanel'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const longText =
  'Очень длинное сообщение пользователя, которое должно полностью раскрываться в увеличенном окне.'
const session: Session = {
  id: 'session-1',
  title: 'Тестовая сессия',
  source: 'codex',
  version: 1,
  events: [
    { id: 'event-1', ts: 0, kind: 'user_message', text: longText },
    { id: 'event-2', ts: 1000, kind: 'assistant_message', text: 'Ответ агента' },
  ],
}
const replay = buildReplay(session)
const rows = replay.steps.map((step, index) => ({ index, step }))
const firstStep = replay.steps[0]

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

function renderPanel(playing: boolean, onPause: () => void, onPlay: () => void, onSelect: () => void) {
  act(() => {
    root.render(
      <ChatPanel
        rows={rows}
        activeIndex={0}
        visibleCount={rows.length}
        time={firstStep.startMs + firstStep.revealMs / 2}
        playing={playing}
        onStepSelect={onSelect}
        onPause={onPause}
        onPlay={onPlay}
        stepJumpToken={0}
      />,
    )
  })
}

function clickExpand(): void {
  const expand = container.querySelector<HTMLButtonElement>('[data-testid="block-expand"]')
  expect(expand).not.toBeNull()
  act(() => expand!.click())
}

function clickClose(): void {
  const close = container.querySelector<HTMLButtonElement>('[data-testid="block-focus-close"]')
  expect(close).not.toBeNull()
  act(() => close!.click())
}

describe('ChatPanel block focus', () => {
  it('pauses on open and resumes on close when playback was running', () => {
    const onPause = vi.fn()
    const onPlay = vi.fn()
    const onSelect = vi.fn()
    renderPanel(true, onPause, onPlay, onSelect)

    const rowText = container.querySelector('.bubble.user p')?.textContent ?? ''
    expect(rowText.length).toBeLessThan(longText.length)

    clickExpand()
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(onSelect).not.toHaveBeenCalled()

    const dialog = container.querySelector('[data-testid="block-focus-dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain(longText)

    clickClose()
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('does not start playback after closing when playback was paused', () => {
    const onPause = vi.fn()
    const onPlay = vi.fn()
    const onSelect = vi.fn()
    renderPanel(false, onPause, onPlay, onSelect)

    clickExpand()
    expect(onPause).not.toHaveBeenCalled()

    clickClose()
    expect(onPlay).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('opens the block and selects the step when an inactive block is clicked', () => {
    const onPause = vi.fn()
    const onPlay = vi.fn()
    const onSelect = vi.fn()
    renderPanel(true, onPause, onPlay, onSelect)

    const inactive = container.querySelector<HTMLDivElement>('.bubble.assistant')
    expect(inactive).not.toBeNull()
    act(() => {
      inactive!.click()
    })

    expect(onSelect).toHaveBeenCalledWith(1)
    expect(onPause).toHaveBeenCalledTimes(1)

    const dialog = container.querySelector('[data-testid="block-focus-dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('Ответ агента')
  })

  it('opens the active block on click without selecting the step', () => {
    const onPause = vi.fn()
    const onPlay = vi.fn()
    const onSelect = vi.fn()
    renderPanel(false, onPause, onPlay, onSelect)

    const active = container.querySelector<HTMLDivElement>('.bubble.user.is-active')
    expect(active).not.toBeNull()
    act(() => {
      active!.click()
    })

    expect(onSelect).not.toHaveBeenCalled()
    expect(onPause).not.toHaveBeenCalled()

    const dialog = container.querySelector('[data-testid="block-focus-dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain(longText)
  })
})

function NavigationHarness({ onTogglePlay }: { onTogglePlay: () => void }) {
  const [activeIndex, setActiveIndex] = useState(0)
  return (
    <ChatPanel
      rows={rows}
      activeIndex={activeIndex}
      visibleCount={rows.length}
      time={firstStep.startMs}
      playing={false}
      onStepSelect={setActiveIndex}
      onNavigateStep={(index) => {
        setActiveIndex(index)
        return true
      }}
      onTogglePlay={onTogglePlay}
      onPause={vi.fn()}
      onPlay={vi.fn()}
      stepJumpToken={0}
    />
  )
}

function renderNavigation(onTogglePlay: () => void): void {
  act(() => {
    root.render(<NavigationHarness onTogglePlay={onTogglePlay} />)
  })
}

describe('ChatPanel block navigation', () => {
  it('keeps the active step on open and switches blocks from the window', () => {
    renderNavigation(vi.fn())

    clickExpand()
    const dialog = container.querySelector('[data-testid="block-focus-dialog"]')!
    expect(dialog.textContent).toContain(longText)
    expect(container.querySelector('[data-testid="block-focus-position"]')?.textContent).toBe(
      '1/2',
    )
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-prev"]')?.disabled,
    ).toBe(true)

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-next"]')!.click()
    })
    expect(dialog.textContent).toContain('Ответ агента')
    expect(container.querySelector('[data-testid="block-focus-position"]')?.textContent).toBe(
      '2/2',
    )
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-next"]')?.disabled,
    ).toBe(true)

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-prev"]')!.click()
    })
    expect(dialog.textContent).toContain(longText)
  })

  it('toggles playback from the window with space', () => {
    const onTogglePlay = vi.fn()
    renderNavigation(onTogglePlay)

    clickExpand()
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }),
      )
    })
    expect(onTogglePlay).toHaveBeenCalledTimes(1)
  })
})

