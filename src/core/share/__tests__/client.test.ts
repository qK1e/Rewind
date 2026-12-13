import { describe, expect, it, vi } from 'vitest'
import {
  ShareError,
  addComment,
  fetchConfig,
  listComments,
  publish,
  readSharedSession,
  revoke,
} from '../client'
import type { Session } from '../../model'

const SESSION: Session = {
  version: 1,
  id: 'demo',
  source: 'codex',
  title: 'Demo',
  events: [],
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

describe('fetchConfig', () => {
  it('читает лимиты и сроки', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ maxBytes: 100, ttlDays: [7, 30], defaultTtlDays: 7 }),
    )
    const config = await fetchConfig('https://share.example', { fetchImpl: fetchImpl as typeof fetch })

    expect(config).toEqual({ maxBytes: 100, ttlDays: [7, 30], defaultTtlDays: 7 })
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://share.example/api/config',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('превращает недоступность сервера в network', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(
      fetchConfig('https://share.example', { fetchImpl: fetchImpl as typeof fetch }),
    ).rejects.toMatchObject({ code: 'network' })
  })
})

describe('publish', () => {
  it('отправляет сессию и возвращает ссылку', async () => {
    const body = {
      id: 'a'.repeat(22),
      url: `https://share.example/s/${'a'.repeat(22)}`,
      expiresAt: '2026-12-09T00:00:00.000Z',
      deleteToken: 'b'.repeat(43),
    }
    const fetchImpl = vi.fn(async () => jsonResponse(body, 201))
    const result = await publish({
      baseUrl: 'https://share.example',
      session: SESSION,
      ttlDays: 7,
      uploadToken: 'token',
      fetchImpl: fetchImpl as typeof fetch,
    })

    expect(result).toEqual(body)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://share.example/api/shares')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token' })
    expect(JSON.parse(String(init.body))).toEqual({ session: SESSION, ttlDays: 7 })
  })

  it.each([
    [413, { error: { code: 'payload_too_large' } }, 'payload_too_large'],
    [429, { error: { code: 'rate_limited' } }, 'rate_limited'],
    [401, { error: { code: 'unauthorized' } }, 'unauthorized'],
    [410, { error: { code: 'expired' } }, 'expired'],
    [400, { error: { code: 'invalid_ttl' } }, 'invalid_ttl'],
  ])('маппит ответ %i в код %s', async (status, body, code) => {
    const fetchImpl = vi.fn(async () => jsonResponse(body, status))
    await expect(
      publish({
        baseUrl: 'https://share.example',
        session: SESSION,
        ttlDays: 7,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toMatchObject({ code, status })
  })

  it('отменяет запрос по внешнему сигналу', async () => {
    const controller = new AbortController()
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
          controller.abort()
        }),
    )

    await expect(
      publish({
        baseUrl: 'https://share.example',
        session: SESSION,
        ttlDays: 7,
        signal: controller.signal,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'aborted' })
  })

  it('завершает запрос по таймауту', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        }),
    )

    await expect(
      publish({
        baseUrl: 'https://share.example',
        session: SESSION,
        ttlDays: 7,
        timeoutMs: 5,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'timeout' })
  })

  it('отклоняет некорректный ответ сервера', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true }, 201))
    await expect(
      publish({
        baseUrl: 'https://share.example',
        session: SESSION,
        ttlDays: 7,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'server' })
  })
})

describe('revoke', () => {
  it('отправляет секрет отзыва', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }))
    await revoke({
      baseUrl: 'https://share.example',
      id: 'abc',
      deleteToken: 'secret',
      fetchImpl: fetchImpl as typeof fetch,
    })

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://share.example/api/shares/abc')
    expect(init.method).toBe('DELETE')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer secret' })
  })

  it('считает повторный отзыв успешным', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { code: 'not_found' } }, 404))
    await expect(
      revoke({
        baseUrl: 'https://share.example',
        id: 'abc',
        deleteToken: 'secret',
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).resolves.toBeUndefined()
  })

  it('пробрасывает ошибку доступа', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { code: 'unauthorized' } }, 401))
    await expect(
      revoke({
        baseUrl: 'https://share.example',
        id: 'abc',
        deleteToken: 'wrong',
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(ShareError)
  })
})

describe('readSharedSession', () => {  it('читает payload и срок из заголовка', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(SESSION, 200, { 'X-Share-Expires-At': '2026-12-09T00:00:00.000Z' }),
    )
    const result = await readSharedSession({
      baseUrl: 'https://share.example',
      id: 'abc',
      fetchImpl: fetchImpl as typeof fetch,
    })

    expect(result.session).toEqual(SESSION)
    expect(result.expiresAt).toBe('2026-12-09T00:00:00.000Z')
  })

  it('отклоняет payload неизвестного формата', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ version: 2, events: [] }))
    await expect(
      readSharedSession({
        baseUrl: 'https://share.example',
        id: 'abc',
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'invalid_payload' })
  })
})

describe('listComments', () => {
  it('читает комментарии публикации', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        comments: [
          {
            id: 'c1',
            target: { kind: 'step', eventId: 'e1' },
            text: 'привет',
            createdAt: '2026-12-13T10:00:00.000Z',
          },
        ],
      }),
    )
    const comments = await listComments({
      baseUrl: 'https://share.example',
      id: 'abc',
      fetchImpl: fetchImpl as typeof fetch,
    })

    expect(comments).toHaveLength(1)
    expect(comments[0].text).toBe('привет')
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://share.example/api/shares/abc/comments')
    expect(init.method).toBe('GET')
  })

  it('возвращает пустой список при некорректном теле', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}))
    await expect(
      listComments({ baseUrl: 'https://share.example', id: 'abc', fetchImpl: fetchImpl as typeof fetch }),
    ).resolves.toEqual([])
  })
})

describe('addComment', () => {
  it('санитизирует текст и цель перед отправкой', async () => {
    const body = {
      comment: {
        id: 'c1',
        target: { kind: 'change', eventId: 'e1', path: 'cart.ts' },
        text: 'файл cart.ts',
        createdAt: '2026-12-13T10:00:00.000Z',
      },
    }
    const fetchImpl = vi.fn(async () => jsonResponse(body, 201))
    const comment = await addComment({
      baseUrl: 'https://share.example',
      id: 'abc',
      text: '  файл D:\\work\\shop\\cart.ts  ',
      target: { kind: 'change', eventId: 'e1', path: 'C:\\work\\shop\\cart.ts' },
      author: 'Анна',
      fetchImpl: fetchImpl as typeof fetch,
    })

    expect(comment.id).toBe('c1')
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://share.example/api/shares/abc/comments')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({
      text: 'файл cart.ts',
      target: { kind: 'change', eventId: 'e1', path: 'cart.ts' },
      author: 'Анна',
    })
  })

  it('не отправляет пустой комментарий', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, 201))
    await expect(
      addComment({
        baseUrl: 'https://share.example',
        id: 'abc',
        text: '   ',
        target: { kind: 'step', eventId: 'e1' },
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'invalid_payload' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('маппит ошибку лимита комментариев', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { code: 'comment_limit' } }, 409))
    await expect(
      addComment({
        baseUrl: 'https://share.example',
        id: 'abc',
        text: 'x',
        target: { kind: 'step', eventId: 'e1' },
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'comment_limit', status: 409 })
  })
})
