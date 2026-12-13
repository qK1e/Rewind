// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionEvent } from '../core/model'
import { ChatRow } from './ChatRow'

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

describe('ChatRow', () => {
  it('opens the block without selecting the step', () => {
    const event: SessionEvent = {
      id: 'event-1',
      ts: 0,
      kind: 'user_message',
      text: 'Покажи этот блок крупнее',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive={false}
          fraction={0.5}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const button = container.querySelector<HTMLButtonElement>('[data-testid="block-expand"]')
    expect(button).not.toBeNull()

    act(() => {
      button!.click()
    })

    expect(onExpand).toHaveBeenCalledWith(event, false)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('expands and selects the step when an inactive block is clicked', () => {
    const event: SessionEvent = {
      id: 'event-1',
      ts: 0,
      kind: 'user_message',
      text: 'Разверни меня кликом',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={3}
          event={event}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const row = container.querySelector<HTMLDivElement>('.bubble.user')
    expect(row).not.toBeNull()
    act(() => {
      row!.click()
    })

    expect(onSelect).toHaveBeenCalledWith(3)
    expect(onExpand).toHaveBeenCalledWith(event, false)
  })

  it('expands the active block without selecting the step', () => {
    const event: SessionEvent = {
      id: 'event-1',
      ts: 0,
      kind: 'user_message',
      text: 'Активный блок',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive
          fraction={1}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const row = container.querySelector<HTMLDivElement>('.bubble.user.is-active')
    expect(row).not.toBeNull()
    act(() => {
      row!.click()
    })

    expect(onExpand).toHaveBeenCalledWith(event, false)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('does not expand when a link inside the block is clicked', () => {
    const event: SessionEvent = {
      id: 'event-link',
      ts: 0,
      kind: 'assistant_message',
      text: 'Смотри [документацию](https://example.com/docs).',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const link = container.querySelector<HTMLAnchorElement>('.bubble.assistant a')
    expect(link).not.toBeNull()
    act(() => {
      link!.click()
    })

    expect(onExpand).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('does not expand when the code copy button is clicked', () => {
    const event: SessionEvent = {
      id: 'event-code',
      ts: 0,
      kind: 'assistant_message',
      text: 'Пример:\n\n```ts\nconst value = 1\n```\n',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const copy = container.querySelector<HTMLButtonElement>('[data-testid="code-copy"]')
    expect(copy).not.toBeNull()
    act(() => {
      copy!.click()
    })

    expect(onExpand).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('does not expand when a note button is clicked', () => {
    const event: SessionEvent = {
      id: 'event-note',
      ts: 0,
      kind: 'user_message',
      text: 'Блок с заметкой',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()
    const onSaveNote = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive={false}
          fraction={1}
          notes={[]}
          onSaveNote={onSaveNote}
          onSelect={onSelect}
          onExpand={onExpand}
        />,
      )
    })

    const add = container.querySelector<HTMLButtonElement>('[data-testid="note-add"]')
    expect(add).not.toBeNull()
    act(() => {
      add!.click()
    })

    expect(onExpand).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="note-input"]')).not.toBeNull()
  })

  it('does not expand while text is selected inside the block', () => {
    const event: SessionEvent = {
      id: 'event-selection',
      ts: 0,
      kind: 'user_message',
      text: 'Текст для выделения',
    }
    const onSelect = vi.fn()
    const onExpand = vi.fn()
    const selection = vi
      .spyOn(window, 'getSelection')
      .mockReturnValue({ toString: () => 'выделено' } as unknown as Selection)

    try {
      act(() => {
        root.render(
          <ChatRow
            index={0}
            event={event}
            conflict={false}
            isActive={false}
            fraction={1}
            onSelect={onSelect}
            onExpand={onExpand}
          />,
        )
      })

      const row = container.querySelector<HTMLDivElement>('.bubble.user')
      act(() => {
        row!.click()
      })

      expect(onExpand).not.toHaveBeenCalled()
      expect(onSelect).not.toHaveBeenCalled()
    } finally {
      selection.mockRestore()
    }
  })

  it('renders assistant Markdown but keeps user text raw', () => {
    const userEvent: SessionEvent = {
      id: 'event-user',
      ts: 0,
      kind: 'user_message',
      text: '**не жирный**',
    }
    const assistantEvent: SessionEvent = {
      id: 'event-assistant',
      ts: 0,
      kind: 'assistant_message',
      text: '**жирный**',
    }

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={userEvent}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.bubble.user')?.textContent).toContain('**не жирный**')
    expect(container.querySelector('.bubble.user strong')).toBeNull()

    act(() => {
      root.render(
        <ChatRow
          index={1}
          event={assistantEvent}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('.bubble.assistant strong')?.textContent).toBe('жирный')
  })

  it('показывает стоимость хода в блоке ассистента', () => {
    const event: SessionEvent = {
      id: 'event-usage',
      ts: 0,
      kind: 'assistant_message',
      text: 'Готово.',
      usage: { inputTokens: 69, outputTokens: 5, cost: 0.0131 },
    }

    act(() => {
      root.render(
        <ChatRow index={0} event={event} conflict={false} isActive={false} fraction={1} onSelect={vi.fn()} />,
      )
    })

    const badge = container.querySelector('[data-testid="turn-usage"]')
    expect(badge?.textContent).toBe('≈0.0131')
  })

  it('не показывает стоимость без расхода', () => {
    const event: SessionEvent = {
      id: 'event-no-usage',
      ts: 0,
      kind: 'assistant_message',
      text: 'Готово.',
    }

    act(() => {
      root.render(
        <ChatRow index={0} event={event} conflict={false} isActive={false} fraction={1} onSelect={vi.fn()} />,
      )
    })

    expect(container.querySelector('[data-testid="turn-usage"]')).toBeNull()
  })

  it('копирует команду tool-вызова, не переключая активный шаг', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const event: SessionEvent = {
      id: 'event-tool',
      ts: 0,
      kind: 'tool',
      callId: 'call-1',
      tool: { name: 'bash', command: 'git status --short' },
      status: 'completed',
    }
    const onSelect = vi.fn()

    act(() => {
      root.render(
        <ChatRow
          index={0}
          event={event}
          conflict={false}
          isActive={false}
          fraction={1}
          onSelect={onSelect}
        />,
      )
    })

    const copyButton = container.querySelector<HTMLButtonElement>('[data-testid="tool-copy"]')
    expect(copyButton).not.toBeNull()

    await act(async () => {
      copyButton!.click()
    })

    expect(writeText).toHaveBeenCalledWith('git status --short')
    expect(onSelect).not.toHaveBeenCalled()
  })
})
