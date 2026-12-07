// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note } from '../core/model'
import { NoteThread } from './NoteThread'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const NOTE: Note = {
  id: 'n1',
  target: { kind: 'step', eventId: 'e1' },
  text: 'проверить вывод',
  createdAt: 1,
  updatedAt: 1,
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function setText(value: string): void {
  const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="note-input"]')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter?.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('NoteThread', () => {
  it('в режиме только для чтения показывает текст без действий', () => {
    act(() => {
      root.render(<NoteThread notes={[NOTE]} readOnly />)
    })

    expect(container.textContent).toContain('проверить вывод')
    expect(container.querySelector('[data-testid="note-edit"]')).toBeNull()
    expect(container.querySelector('[data-testid="note-delete"]')).toBeNull()
    expect(container.querySelector('[data-testid="note-add"]')).toBeNull()
  })

  it('пустой текст удаляет существующую заметку', () => {
    const onDelete = vi.fn()
    act(() => {
      root.render(<NoteThread notes={[NOTE]} onDelete={onDelete} />)
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="note-edit"]')!.click()
    })
    setText('   ')
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="note-save"]')!.click()
    })
    expect(onDelete).toHaveBeenCalledWith('n1')
  })

  it('блокирует добавление при достигнутом лимите', () => {
    act(() => {
      root.render(<NoteThread notes={[]} limitReached onSave={vi.fn()} />)
    })
    const add = container.querySelector<HTMLButtonElement>('[data-testid="note-add"]')!
    expect(add.disabled).toBe(true)
    expect(container.querySelector('[data-testid="note-limit"]')?.textContent).toContain(
      'Достигнут лимит',
    )
  })
})