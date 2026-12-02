// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SharedSessionState } from '../hooks/useSharedSession'
import { ShareViewerStatus } from './ShareViewerStatus'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

function render(state: SharedSessionState, onRetry = vi.fn()): void {
  act(() => {
    root.render(<ShareViewerStatus state={state} onRetry={onRetry} />)
  })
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

describe('ShareViewerStatus', () => {
  it('показывает загрузку', () => {
    render({ kind: 'loading' })
    expect(container.querySelector('[data-testid="share-viewer-loading"]')).not.toBeNull()
    expect(container.textContent).toContain('Загружаем сессию')
  })

  it('показывает, что ссылка не найдена', () => {
    render({ kind: 'not_found' })
    const block = container.querySelector('[data-testid="share-viewer-not-found"]')
    expect(block?.textContent).toContain('Ссылка не найдена')
    expect(block?.textContent).toContain('Открыть Rewind')
  })

  it('показывает, что срок ссылки истёк', () => {
    render({ kind: 'expired' })
    expect(container.querySelector('[data-testid="share-viewer-expired"]')?.textContent).toContain(
      'Срок действия ссылки истёк',
    )
  })

  it('показывает повреждённый payload', () => {
    render({ kind: 'invalid' })
    expect(container.querySelector('[data-testid="share-viewer-invalid"]')?.textContent).toContain(
      'неизвестного формата',
    )
  })

  it('показывает сетевую ошибку и повторяет запрос', () => {
    const onRetry = vi.fn()
    render({ kind: 'network', message: 'Сервер недоступен' }, onRetry)

    expect(container.querySelector('[data-testid="share-viewer-network"]')?.textContent).toContain(
      'Сервер недоступен',
    )
    act(() =>
      container.querySelector<HTMLButtonElement>('[data-testid="share-viewer-retry"]')!.click(),
    )
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
