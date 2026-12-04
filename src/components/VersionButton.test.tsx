// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VersionButton } from './VersionButton'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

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

describe('VersionButton', () => {
  it('shows the version and opens the about dialog on click', () => {
    const onClick = vi.fn()
    act(() => {
      root.render(<VersionButton version="1.0.0" onClick={onClick} />)
    })

    const button = container.querySelector('[data-testid="app-version"]') as HTMLButtonElement
    expect(button.textContent).toBe('v1.0.0')
    expect(button.getAttribute('aria-label')).toBe('О программе, версия 1.0.0')

    act(() => button.click())
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
