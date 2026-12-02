// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ChangelogEntry } from '../lib/changelog'
import { WhatsNewDialog } from './WhatsNewDialog'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const entries: ChangelogEntry[] = [
  {
    version: '1.2.0',
    date: '2026-12-10',
    categories: [{ title: 'Added', items: ['Новая функция.'] }],
    loose: [],
  },
]

let container: HTMLDivElement
let root: Root
let onClose: Mock<() => void>

function render(): void {
  act(() => {
    root.render(<WhatsNewDialog entries={entries} onClose={onClose} />)
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  onClose = vi.fn<() => void>()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('WhatsNewDialog', () => {
  it('shows the changes for the new version', () => {
    render()

    expect(container.textContent).toContain('Что нового')
    expect(container.textContent).toContain('v1.2.0')
    expect(container.textContent).toContain('Новая функция.')
  })

  it('closes with the button, Escape and a backdrop click', () => {
    render()

    const close = container.querySelector('[data-testid="whats-new-close"]') as HTMLButtonElement
    act(() => close.click())
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)

    const overlay = container.querySelector('[data-testid="whats-new-overlay"]') as HTMLElement
    act(() => overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
