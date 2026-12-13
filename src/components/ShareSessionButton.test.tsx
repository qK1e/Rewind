// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Session } from '../core/model'
import { ShareSessionButton } from './ShareSessionButton'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const SESSION: Session = {
  version: 1,
  id: 'demo',
  source: 'codex',
  title: 'Demo',
  events: [{ kind: 'user_message', id: 'e1', ts: 1, text: 'hello' }],
}

let container: HTMLDivElement
let root: Root

function element<T extends HTMLElement>(testId: string): T {
  const found = container.querySelector<T>(`[data-testid="${testId}"]`)
  if (!found) throw new Error(`элемент ${testId} не найден`)
  return found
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

describe('ShareSessionButton', () => {
  it('показывает кнопку и открывает диалог по нажатию', () => {
    act(() => {
      root.render(<ShareSessionButton session={SESSION} stepCount={1} />)
    })

    act(() => element<HTMLButtonElement>('share-session').click())
    expect(container.querySelector('[data-testid="share-dialog"]')).not.toBeNull()
  })

  it('закрывает диалог, не трогая сессию', () => {
    act(() => {
      root.render(<ShareSessionButton session={SESSION} stepCount={1} />)
    })
    act(() => element<HTMLButtonElement>('share-session').click())

    act(() => element<HTMLButtonElement>('share-close').click())
    expect(container.querySelector('[data-testid="share-dialog"]')).toBeNull()
  })

  it('не показывает кнопку и диалог в режиме только для чтения', () => {
    act(() => {
      root.render(<ShareSessionButton session={SESSION} stepCount={1} readOnly />)
    })

    expect(container.querySelector('[data-testid="share-session"]')).toBeNull()
    expect(container.querySelector('[data-testid="share-dialog"]')).toBeNull()
    expect(container.querySelector('.session-share')).toBeNull()
  })
})
