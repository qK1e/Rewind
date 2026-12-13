// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReplayStep } from '../core/engine/replay'
import type { Comment } from '../core/model'
import { CommentsDialog } from './CommentsDialog'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const STEPS = [
  { event: { id: 'e1', kind: 'user_message', ts: 1, text: 'привет' } },
] as unknown as ReplayStep[]

const COMMENTS: Comment[] = [
  {
    id: 'c1',
    target: { kind: 'step', eventId: 'e1' },
    text: 'комментарий к шагу',
    createdAt: 1,
  },
  {
    id: 'c2',
    target: { kind: 'change', eventId: 'e1', path: 'src/a.ts' },
    text: 'комментарий к файлу',
    createdAt: 2,
    author: 'Анна',
  },
]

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

describe('CommentsDialog', () => {
  it('перечисляет комментарии и переходит к цели', () => {
    const onNavigate = vi.fn()
    act(() => {
      root.render(
        <CommentsDialog
          comments={COMMENTS}
          steps={STEPS}
          onNavigate={onNavigate}
          onClose={vi.fn()}
        />,
      )
    })

    expect(container.querySelectorAll('[data-testid="comments-entry"]')).toHaveLength(2)
    act(() => {
      container.querySelectorAll<HTMLButtonElement>('[data-testid="comments-entry"]')[1].click()
    })
    expect(onNavigate).toHaveBeenCalledWith(COMMENTS[1])
    expect(container.textContent).toContain('src/a.ts')
  })

  it('показывает пустой список без комментариев', () => {
    act(() => {
      root.render(
        <CommentsDialog comments={[]} steps={STEPS} onNavigate={vi.fn()} onClose={vi.fn()} />,
      )
    })
    expect(container.querySelector('[data-testid="comments-empty"]')).not.toBeNull()
  })
})
