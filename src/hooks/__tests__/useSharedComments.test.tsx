// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Comment, NoteTarget } from '../../core/model'
import { ShareError } from '../../core/share/client'
import { useSharedComments } from '../useSharedComments'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const COMMENT: Comment = {
  id: 'c1',
  target: { kind: 'step', eventId: 'e1' },
  text: 'привет',
  createdAt: 1_000,
}

let container: HTMLDivElement
let root: Root

function Probe({
  id,
  list,
  add,
}: {
  id: string
  list: (input: { baseUrl: string; id: string; signal?: AbortSignal }) => Promise<Comment[]>
  add: (input: {
    baseUrl: string
    id: string
    target: NoteTarget
    text: string
    author?: string
  }) => Promise<Comment>
}) {
  const { state, retry, addComment } = useSharedComments(id, {
    list,
    add,
    origin: 'https://share.example',
  })
  return (
    <div>
      <span data-testid="kind">{state.kind}</span>
      {state.kind === 'ready' ? (
        <span data-testid="count">{state.comments.length}</span>
      ) : null}
      {state.kind === 'error' ? (
        <button type="button" data-testid="retry" onClick={retry}>
          Повторить
        </button>
      ) : null}
      <button
        type="button"
        data-testid="add"
        onClick={() => void addComment({ kind: 'step', eventId: 'e1' }, 'новый')}
      >
        Добавить
      </button>
    </div>
  )
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function kind(): string | null | undefined {
  return container.querySelector('[data-testid="kind"]')?.textContent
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

describe('useSharedComments', () => {
  it('загружает комментарии публикации', async () => {
    const list = vi.fn(async () => [COMMENT])
    const add = vi.fn(async () => COMMENT)
    act(() => root.render(<Probe id="abc" list={list} add={add} />))
    expect(kind()).toBe('loading')

    await flush()

    expect(kind()).toBe('ready')
    expect(container.querySelector('[data-testid="count"]')?.textContent).toBe('1')
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'https://share.example', id: 'abc' }),
    )
  })

  it('отправляет комментарий и добавляет его в состояние', async () => {
    const created: Comment = { ...COMMENT, id: 'c2', text: 'новый' }
    const list = vi.fn(async () => [] as Comment[])
    const add = vi.fn(async () => created)
    act(() => root.render(<Probe id="abc" list={list} add={add} />))
    await flush()

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="add"]')!.click())
    await flush()

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'https://share.example', id: 'abc', text: 'новый' }),
    )
    expect(container.querySelector('[data-testid="count"]')?.textContent).toBe('1')
  })

  it('показывает ошибку и повторяет запрос', async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce(new ShareError('network'))
      .mockResolvedValueOnce([COMMENT])
    const add = vi.fn(async () => COMMENT)
    act(() => root.render(<Probe id="abc" list={list} add={add} />))
    await flush()
    expect(kind()).toBe('error')

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="retry"]')!.click())
    await flush()

    expect(kind()).toBe('ready')
    expect(list).toHaveBeenCalledTimes(2)
  })
})
