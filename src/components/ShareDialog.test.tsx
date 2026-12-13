// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShareError } from '../core/share/client'
import type { Session } from '../core/model'
import { addShareLink, loadShareLinks } from '../lib/shareHistory'
import { ShareDialog, type ShareDialogClient } from './ShareDialog'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

const SESSION: Session = {
  version: 1,
  id: 'demo',
  source: 'codex',
  title: 'Demo session',
  events: [
    { kind: 'user_message', id: 'e1', ts: 1, text: 'hello' },
    { kind: 'assistant_message', id: 'e2', ts: 2, text: 'world' },
  ],
}

const RESULT = {
  id: 'a'.repeat(22),
  url: `https://share.example/s/${'a'.repeat(22)}`,
  expiresAt: '2026-12-09T00:00:00.000Z',
  deleteToken: 'b'.repeat(43),
}

// Часы диалога зафиксированы раньше `expiresAt`, чтобы история ссылок не
// зависела от текущей даты на машине.
const NOW = Date.parse('2026-12-02T00:00:00.000Z')

let container: HTMLDivElement
let root: Root
let local: MemoryStorage
let session: MemoryStorage
const onClose = vi.fn()
let writeText: ReturnType<typeof vi.fn>

function element<T extends HTMLElement>(testId: string): T {
  const found = container.querySelector<T>(`[data-testid="${testId}"]`)
  if (!found) throw new Error(`элемент ${testId} не найден`)
  return found
}

function optional(testId: string): HTMLElement | null {
  return container.querySelector(`[data-testid="${testId}"]`)
}

function client(overrides: Partial<ShareDialogClient> = {}): ShareDialogClient {
  return {
    fetchConfig: vi.fn(async () => ({ maxBytes: 4096, ttlDays: [7, 30], defaultTtlDays: 7 })),
    publish: vi.fn(async () => RESULT),
    revoke: vi.fn(async () => undefined),
    ...overrides,
  }
}

function render(
  overrides: {
    client?: ShareDialogClient
    initialBaseUrl?: string
    payloadBytes?: number
    session?: Session
    readOnly?: boolean
  } = {},
): ShareDialogClient {
  const api = overrides.client ?? client()
  act(() => {
    root.render(
      <ShareDialog
        session={overrides.session ?? SESSION}
        client={api}
        storage={{ local, session }}
        initialBaseUrl={overrides.initialBaseUrl ?? 'https://share.example'}
        payloadBytes={overrides.payloadBytes}
        readOnly={overrides.readOnly}
        now={() => NOW}
        onClose={onClose}
      />,
    )
  })
  return api
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function confirmAndPublish(): Promise<void> {
  act(() => element<HTMLInputElement>('share-confirm').click())
  act(() => element<HTMLButtonElement>('share-publish').click())
  await flush()
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  local = new MemoryStorage()
  session = new MemoryStorage()
  onClose.mockClear()
  writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ShareDialog', () => {
  it('показывает число заметок, которые станут публичными', async () => {
    render({
      session: {
        ...SESSION,
        notes: [
          {
            id: 'n1',
            target: { kind: 'step', eventId: 'e1' },
            text: 'заметка',
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      },
    })
    await flush()

    expect(element('share-notes').textContent).toBe('1')
    expect(element('share-warning').textContent).toContain('заметки')
  })

  it('блокирует публикацию без подтверждения', async () => {
    render()
    await flush()

    expect(element<HTMLButtonElement>('share-publish').disabled).toBe(true)
    act(() => element<HTMLInputElement>('share-confirm').click())
    expect(element<HTMLButtonElement>('share-publish').disabled).toBe(false)
  })

  it('публикует сессию, показывает ссылку и сохраняет её в историю', async () => {
    const api = render()
    await flush()
    await confirmAndPublish()

    expect(api.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: 'https://share.example',
        ttlDays: 7,
        session: expect.objectContaining({ title: 'Demo session' }),
      }),
    )
    expect(element<HTMLInputElement>('share-link').value).toBe(RESULT.url)
    expect(element('share-expiry').textContent).toContain('2026')
    expect(loadShareLinks(local, NOW)).toHaveLength(1)

    act(() => element<HTMLButtonElement>('share-copy').click())
    await flush()
    expect(writeText).toHaveBeenCalledWith(RESULT.url)
    expect(element('share-copy').textContent).toBe('Скопировано')
  })

  it('отзывает ссылку и убирает её из истории', async () => {
    const revoke = vi.fn(async () => undefined)
    render({ client: client({ revoke }) })
    await flush()
    await confirmAndPublish()

    act(() => element<HTMLButtonElement>('share-revoke').click())
    await flush()

    expect(revoke).toHaveBeenCalledWith({
      baseUrl: 'https://share.example',
      id: RESULT.id,
      deleteToken: RESULT.deleteToken,
    })
    expect(optional('share-revoked')).not.toBeNull()
    expect(loadShareLinks(local, NOW)).toHaveLength(0)
  })

  it('показывает ошибку сервера и позволяет повторить', async () => {
    const publish = vi.fn(async () => {
      throw new ShareError('payload_too_large')
    })
    render({ client: client({ publish }) })
    await flush()
    await confirmAndPublish()

    expect(optional('share-error')?.textContent).toContain('превышает допустимый размер')
    expect(optional('share-retry')).not.toBeNull()
  })

  it('не публикует сессию больше лимита сервера', async () => {
    render({ payloadBytes: 5000 })
    await flush()

    expect(container.textContent).toContain('Сессия слишком велика')
    act(() => element<HTMLInputElement>('share-confirm').click())
    expect(element<HTMLButtonElement>('share-publish').disabled).toBe(true)
  })

  it('получает лимиты с сервера и показывает ошибку проверки', async () => {
    const fetchConfig = vi.fn(async () => {
      throw new ShareError('network')
    })
    render({ client: client({ fetchConfig }) })
    await flush()

    expect(element('share-config-status').textContent).toContain('Сервер недоступен')
    expect(element('share-config-status').getAttribute('role')).toBe('alert')
    expect(element('share-config-status').className).toContain('share-config-error')
    expect(element<HTMLInputElement>('share-base-url').getAttribute('aria-invalid')).toBe('true')
    act(() => element<HTMLInputElement>('share-confirm').click())
    expect(element<HTMLButtonElement>('share-publish').disabled).toBe(true)
  })

  it('не отправляет данные без адреса сервера', async () => {
    render({ initialBaseUrl: '' })
    await flush()

    expect(element('share-config-status').textContent).toContain('Укажите адрес')
    act(() => element<HTMLInputElement>('share-confirm').click())
    expect(element<HTMLButtonElement>('share-publish').disabled).toBe(true)
  })

  it('отменяет загрузку по кнопке', async () => {
    let aborted = false
    const publish = vi.fn(
      (input: { signal?: AbortSignal }) =>
        new Promise<never>((_resolve, reject) => {
          input.signal?.addEventListener('abort', () => {
            aborted = true
            reject(new ShareError('aborted'))
          })
        }),
    )
    render({ client: client({ publish: publish as never }) })
    await flush()
    await confirmAndPublish()

    expect(optional('share-progress')).not.toBeNull()
    act(() => element<HTMLButtonElement>('share-cancel-upload').click())
    await flush()

    expect(aborted).toBe(true)
    expect(optional('share-publish')).not.toBeNull()
  })

  it('показывает и отзывает ссылки из истории после перезапуска', async () => {
    const revoke = vi.fn(async () => undefined)
    addShareLink(
      {
        ...RESULT,
        title: 'Старая сессия',
        createdAt: NOW,
      },
      local,
      NOW,
    )
    render({ client: client({ revoke }) })
    await flush()

    expect(element('share-history').textContent).toContain('Старая сессия')
    act(() => element<HTMLButtonElement>(`share-history-revoke-${RESULT.id}`).click())
    await flush()

    expect(revoke).toHaveBeenCalled()
    expect(optional('share-history')).toBeNull()
  })

  it('закрывается по Escape и сообщает об закрытии', async () => {
    render()
    await flush()

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('в режиме только для чтения не показывает диалог и кнопку «Опубликовать»', async () => {
    render({ readOnly: true })
    await flush()

    expect(optional('share-overlay')).toBeNull()
    expect(optional('share-dialog')).toBeNull()
    expect(optional('share-publish')).toBeNull()
  })
})
