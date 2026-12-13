// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Comment, Note, SessionEvent } from '../core/model'
import { BlockFocusModal } from './BlockFocusModal'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const toolEvent: SessionEvent = {
  id: 'tool-1',
  ts: 0,
  kind: 'tool',
  callId: 'call-1',
  status: 'completed',
  tool: {
    name: 'notebook_edit',
    path: 'notebook.ipynb',
    cellId: 'cell-1',
    cellType: 'code',
    editMode: 'replace',
    oldSource: 'old value',
    newSource: 'new value',
  },
  output: 'полный вывод инструмента',
  agent: { threadId: 'thread-1', path: 'agent/worker' },
}

const NOTE: Note = {
  id: 'n1',
  target: { kind: 'step', eventId: 'tool-1' },
  text: 'заметка из фокуса',
  createdAt: 1,
  updatedAt: 1,
}

let container: HTMLDivElement
let root: Root
let trigger: HTMLButtonElement
let mounted = true

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  trigger = document.createElement('button')
  trigger.textContent = 'Развернуть'
  document.body.append(trigger)
  root = createRoot(container)
  mounted = true
})

afterEach(() => {
  if (mounted) act(() => root.unmount())
  container.remove()
  trigger.remove()
})

function renderModal(onClose = vi.fn()): void {
  act(() => {
    root.render(<BlockFocusModal event={toolEvent} conflict={false} onClose={onClose} />)
  })
}

interface NavHandlers {
  onPrev?: () => void
  onNext?: () => void
  onTogglePlay?: () => void
  canPrev?: boolean
  canNext?: boolean
  position?: { current: number; total: number }
}

function renderModalWithNav(handlers: NavHandlers = {}): void {
  act(() => {
    root.render(
      <BlockFocusModal
        event={toolEvent}
        conflict={false}
        onClose={vi.fn()}
        position={handlers.position ?? { current: 2, total: 5 }}
        canPrev={handlers.canPrev ?? true}
        canNext={handlers.canNext ?? true}
        onPrev={handlers.onPrev ?? vi.fn()}
        onNext={handlers.onNext ?? vi.fn()}
        onTogglePlay={handlers.onTogglePlay}
      />,
    )
  })
}

function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  })
}

describe('BlockFocusModal navigation', () => {
  it('shows the block position and navigates with buttons', () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    renderModalWithNav({ onPrev, onNext, position: { current: 2, total: 5 } })

    expect(container.querySelector('[data-testid="block-focus-position"]')?.textContent).toBe(
      '2/5',
    )

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-next"]')!.click()
    })
    expect(onNext).toHaveBeenCalledTimes(1)

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-prev"]')!.click()
    })
    expect(onPrev).toHaveBeenCalledTimes(1)
  })

  it('disables navigation at the boundaries', () => {
    renderModalWithNav({ canPrev: false, canNext: true })
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-prev"]')?.disabled,
    ).toBe(true)
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="block-focus-next"]')?.disabled,
    ).toBe(false)
  })

  it('navigates with the arrow keys without closing', () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    renderModalWithNav({ onPrev, onNext })

    press('ArrowRight')
    expect(onNext).toHaveBeenCalledTimes(1)
    press('ArrowLeft')
    expect(onPrev).toHaveBeenCalledTimes(1)

    expect(container.querySelector('[data-testid="block-focus-dialog"]')).not.toBeNull()
  })

  it('toggles playback with space', () => {
    const onTogglePlay = vi.fn()
    renderModalWithNav({ onTogglePlay })

    press(' ', { code: 'Space' })
    expect(onTogglePlay).toHaveBeenCalledTimes(1)
  })

  it('ignores navigation keys with modifier keys', () => {
    const onNext = vi.fn()
    const onTogglePlay = vi.fn()
    renderModalWithNav({ onNext, onTogglePlay })

    press('ArrowRight', { ctrlKey: true })
    press(' ', { code: 'Space', metaKey: true })
    expect(onNext).not.toHaveBeenCalled()
    expect(onTogglePlay).not.toHaveBeenCalled()
  })

  it('does not hijack keys while typing a note', () => {
    const onNext = vi.fn()
    const onTogglePlay = vi.fn()
    act(() => {
      root.render(
        <BlockFocusModal
          event={toolEvent}
          conflict={false}
          notes={[NOTE]}
          onSaveNote={vi.fn()}
          onClose={vi.fn()}
          position={{ current: 2, total: 5 }}
          canPrev
          canNext
          onPrev={vi.fn()}
          onNext={onNext}
          onTogglePlay={onTogglePlay}
        />,
      )
    })

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="note-add"]')!.click()
    })
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="note-input"]')!
    textarea.focus()

    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }),
      )
    })
    expect(onNext).not.toHaveBeenCalled()
    expect(onTogglePlay).not.toHaveBeenCalled()
  })
})

describe('BlockFocusModal', () => {
  it('shows the full tool block with metadata and cell diff', () => {
    renderModal()

    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(container.textContent).toContain('notebook')
    expect(container.textContent).toContain('notebook.ipynb')
    expect(container.textContent).toContain('agent/worker')
    expect(container.textContent).toContain('полный вывод инструмента')
    expect(container.textContent).toContain('old value')
    expect(container.textContent).toContain('new value')
  })

  it('shows notes and adds a new one from the expanded block', () => {
    const onSaveNote = vi.fn()
    act(() => {
      root.render(
        <BlockFocusModal
          event={toolEvent}
          conflict={false}
          notes={[NOTE]}
          onSaveNote={onSaveNote}
          onClose={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('заметка из фокуса')
    expect(container.querySelector('[data-testid="step-note-badge"]')?.textContent).toContain('1')

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="note-add"]')!.click()
    })
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="note-input"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    act(() => {
      setter?.call(textarea, 'новая заметка')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="note-save"]')!.click()
    })

    expect(onSaveNote).toHaveBeenCalledWith('tool-1', null, 'новая заметка')
  })

  it('shows comments and adds a new one from the expanded block', async () => {
    const onAddComment = vi.fn(async () => undefined)
    const comment: Comment = {
      id: 'c1',
      target: { kind: 'step', eventId: 'tool-1' },
      text: 'комментарий из фокуса',
      createdAt: 1,
    }
    act(() => {
      root.render(
        <BlockFocusModal
          event={toolEvent}
          conflict={false}
          comments={[comment]}
          canComment
          commentAuthor="Анна"
          onCommentAuthorChange={vi.fn()}
          onAddComment={onAddComment}
          onClose={vi.fn()}
        />,
      )
    })

    expect(container.textContent).toContain('комментарий из фокуса')
    expect(container.querySelector('[data-testid="step-comment-badge"]')?.textContent).toContain('1')

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="focus-comment-thread"] [data-testid="comment-add"]',
        )!
        .click()
    })
    const textarea = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="focus-comment-thread"] [data-testid="comment-input"]',
    )!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    act(() => {
      setter?.call(textarea, 'новый комментарий')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="focus-comment-thread"] [data-testid="comment-save"]',
        )!
        .click()
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(onAddComment).toHaveBeenCalledWith({ kind: 'step', eventId: 'tool-1' }, 'новый комментарий')
  })

  it('closes only from the close button', () => {
    const onClose = vi.fn()
    renderModal(onClose)

    const close = container.querySelector<HTMLButtonElement>('[data-testid="block-focus-close"]')
    act(() => close!.click())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not close on Escape', () => {
    const onClose = vi.fn()
    renderModal(onClose)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="block-focus-dialog"]')).not.toBeNull()
  })

  it('does not close on a backdrop click', () => {
    const onClose = vi.fn()
    renderModal(onClose)

    const overlay = container.querySelector<HTMLElement>('[data-testid="block-focus-overlay"]')
    act(() => {
      overlay!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      overlay!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="block-focus-dialog"]')).not.toBeNull()
  })

  it('keeps focus inside the dialog while tabbing', () => {
    renderModal()

    const dialog = container.querySelector<HTMLElement>('[data-testid="block-focus-dialog"]')!
    const close = container.querySelector<HTMLButtonElement>('[data-testid="block-focus-close"]')
    const copy = container.querySelector<HTMLButtonElement>('[data-testid="tool-copy"]')
    expect(document.activeElement).toBe(close)

    // Shift+Tab с первого элемента уходит на последний доступный внутри диалога.
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
      )
    })
    expect(document.activeElement).toBe(copy)
    expect(dialog.contains(document.activeElement)).toBe(true)

    // Tab с последнего элемента возвращает фокус на первый, не выходя из диалога.
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(close)
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('returns focus to the trigger after closing', () => {
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    renderModal()
    act(() => root.unmount())
    mounted = false

    expect(document.activeElement).toBe(trigger)
  })
})
