// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { AboutDialog, RELEASES_URL } from './AboutDialog'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const entries = [
  {
    version: '1.0.0',
    date: '2026-12-02',
    categories: [{ title: 'Added', items: ['Первый стабильный релиз.'] }],
    loose: [],
  },
]

let container: HTMLDivElement
let root: Root
let onClose: Mock<() => void>

function render(): void {
  act(() => {
    root.render(<AboutDialog version="1.0.0" entries={entries} onClose={onClose} />)
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  onClose = vi.fn<() => void>()
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('AboutDialog', () => {
  it('shows the version, releases link and changelog', () => {
    render()

    expect(container.textContent).toContain('О программе')
    expect(container.textContent).toContain('v1.0.0')
    expect(container.textContent).toContain(RELEASES_URL)
    expect(container.textContent).toContain('v1.0.0')
    expect(container.textContent).toContain('Лицензия MIT')
    expect(container.textContent).toContain('Первый стабильный релиз.')
  })

  it('closes with the button, Escape and a backdrop click', () => {
    render()

    const close = container.querySelector('[data-testid="about-close"]') as HTMLButtonElement
    act(() => close.click())
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)

    const overlay = container.querySelector('[data-testid="about-overlay"]') as HTMLElement
    act(() => overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('copies the releases url', async () => {
    render()

    const copy = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Скопировать ссылку',
    )
    await act(async () => {
      copy?.click()
      await Promise.resolve()
    })

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(RELEASES_URL)
    expect(container.textContent).toContain('Скопировано')
  })
})
