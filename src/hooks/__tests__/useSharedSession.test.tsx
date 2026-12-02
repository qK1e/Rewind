// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildReplay } from '../../core/engine/replay'
import type { Session } from '../../core/model'
import type { PrepareRequest, PreparedSession } from '../../core/pipeline/protocol'
import { ShareError } from '../../core/share/client'
import { useSharedSession } from '../useSharedSession'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const SESSION: Session = {
  version: 1,
  id: 'demo',
  source: 'codex',
  title: 'Shared demo',
  events: [{ kind: 'user_message', id: 'e1', ts: 1, text: 'hello' }],
}

const prepareFake = vi.fn(async (request: PrepareRequest): Promise<PreparedSession> => {
  if (request.kind !== 'session') throw new Error('ожидалась готовая сессия')
  return { session: request.session, replay: buildReplay(request.session) }
})

let container: HTMLDivElement
let root: Root

function Probe({
  id,
  read,
}: {
  id: string
  read: (input: { baseUrl: string; id: string; signal?: AbortSignal }) => Promise<{
    session: Session
    expiresAt: string | null
  }>
}) {
  const { state, retry } = useSharedSession(id, {
    read,
    prepare: prepareFake as never,
    origin: 'https://share.example',
  })
  return (
    <div>
      <span data-testid="kind">{state.kind}</span>
      {state.kind === 'ready' ? (
        <span data-testid="steps">{state.prepared.replay.steps.length}</span>
      ) : null}
      {state.kind === 'network' ? (
        <button type="button" data-testid="retry" onClick={retry}>
          Повторить
        </button>
      ) : null}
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
  prepareFake.mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('useSharedSession', () => {
  it('загружает и готовит опубликованную сессию', async () => {
    const read = vi.fn(async () => ({ session: SESSION, expiresAt: '2026-12-09T00:00:00.000Z' }))
    act(() => root.render(<Probe id="abc" read={read} />))

    expect(kind()).toBe('loading')
    await flush()

    expect(kind()).toBe('ready')
    expect(container.querySelector('[data-testid="steps"]')?.textContent).toBe('1')
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'https://share.example', id: 'abc' }),
    )
  })

  it.each([
    ['not_found', 'not_found'],
    ['expired', 'expired'],
    ['invalid_payload', 'invalid'],
    ['unsupported_version', 'invalid'],
    ['network', 'network'],
    ['rate_limited', 'network'],
  ] as const)('показывает состояние %s для кода %s', async (code, expected) => {
    const read = vi.fn(async () => {
      throw new ShareError(code)
    })
    act(() => root.render(<Probe id="abc" read={read} />))
    await flush()

    expect(kind()).toBe(expected)
  })

  it('повторяет запрос после сетевой ошибки', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new ShareError('network'))
      .mockResolvedValueOnce({ session: SESSION, expiresAt: null })
    act(() => root.render(<Probe id="abc" read={read} />))
    await flush()
    expect(kind()).toBe('network')

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="retry"]')!.click())
    await flush()

    expect(kind()).toBe('ready')
    expect(read).toHaveBeenCalledTimes(2)
    expect(prepareFake).toHaveBeenCalledTimes(1)
  })
})
