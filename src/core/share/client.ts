import type { Comment, NoteTarget, Session } from '../model'
import {
  coerceComment,
  coerceComments,
  normalizeCommentText,
  sanitizeCommentTarget,
  sanitizeCommentText,
} from '../comments/comments'

export type ShareErrorCode =
  | 'invalid_payload'
  | 'unsupported_version'
  | 'invalid_ttl'
  | 'payload_too_large'
  | 'comment_limit'
  | 'rate_limited'
  | 'unauthorized'
  | 'origin_not_allowed'
  | 'not_found'
  | 'expired'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'server'

const DEFAULT_MESSAGES: Record<ShareErrorCode, string> = {
  invalid_payload: 'Сервер не принял данные сессии',
  unsupported_version: 'Сервер не поддерживает эту версию сессии',
  invalid_ttl: 'Сервер не принял выбранный срок жизни',
  payload_too_large: 'Сессия превышает допустимый размер',
  comment_limit: 'Достигнут лимит комментариев для этой ссылки',
  rate_limited: 'Слишком много публикаций, попробуйте позже',
  unauthorized: 'Сервер отклонил токен доступа',
  origin_not_allowed: 'Сервер не разрешает публикацию с этого клиента',
  not_found: 'Публикация не найдена',
  expired: 'Срок действия ссылки истёк',
  network: 'Сервер публикации недоступен',
  timeout: 'Сервер не ответил вовремя',
  aborted: 'Загрузка отменена',
  server: 'Сервер вернул ошибку',
}

const KNOWN_CODES = new Set<string>(Object.keys(DEFAULT_MESSAGES))

export class ShareError extends Error {
  readonly code: ShareErrorCode
  readonly status?: number

  constructor(code: ShareErrorCode, status?: number, message?: string) {
    super(message ?? DEFAULT_MESSAGES[code])
    this.name = 'ShareError'
    this.code = code
    this.status = status
  }
}

export interface ShareServerConfig {
  maxBytes: number
  ttlDays: number[]
  defaultTtlDays: number
}

export const DEFAULT_SHARE_CONFIG: ShareServerConfig = {
  maxBytes: 25 * 1024 * 1024,
  ttlDays: [7, 30],
  defaultTtlDays: 7,
}

export interface PublishResult {
  id: string
  url: string
  expiresAt: string
  deleteToken: string
}

export interface SharedSession {
  session: Session
  expiresAt: string | null
}

export interface RequestOptions {
  baseUrl: string
  path: string
  method?: string
  body?: unknown
  bearerToken?: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

interface RawResponse {
  status: number
  headers: Headers
  body: unknown
}

const DEFAULT_TIMEOUT_MS = 60_000

function shareUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`
}

function errorFromResponse(status: number, body: unknown): ShareError {
  const container = body as { error?: { code?: unknown; message?: unknown } } | undefined
  const serverCode = container?.error?.code
  const serverMessage =
    typeof container?.error?.message === 'string' ? container.error.message : undefined

  if (typeof serverCode === 'string' && KNOWN_CODES.has(serverCode)) {
    return new ShareError(serverCode as ShareErrorCode, status, serverMessage)
  }
  if (status === 401) return new ShareError('unauthorized', status, serverMessage)
  if (status === 413) return new ShareError('payload_too_large', status, serverMessage)
  if (status === 429) return new ShareError('rate_limited', status, serverMessage)
  return new ShareError('server', status, serverMessage)
}

async function request(options: RequestOptions): Promise<RawResponse> {
  if (options.signal?.aborted) throw new ShareError('aborted')

  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let timedOut = false
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, timeoutMs)
      : undefined
  const onAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onAbort, { once: true })

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.bearerToken) headers.Authorization = `Bearer ${options.bearerToken}`

  let response: Response
  try {
    response = await (options.fetchImpl ?? fetch)(shareUrl(options.baseUrl, options.path), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    })
  } catch (cause) {
    if (timedOut) throw new ShareError('timeout')
    if (options.signal?.aborted) throw new ShareError('aborted')
    if (cause instanceof ShareError) throw cause
    throw new ShareError('network')
  } finally {
    if (timer) clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }

  const text = await response.text()
  let body: unknown
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
  }

  if (!response.ok) throw errorFromResponse(response.status, body)
  return { status: response.status, headers: response.headers, body }
}

export async function fetchConfig(
  baseUrl: string,
  options: { signal?: AbortSignal; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<ShareServerConfig> {
  const response = await request({ baseUrl, path: '/api/config', ...options })
  const body = response.body as Partial<ShareServerConfig> | undefined
  if (
    !body ||
    typeof body.maxBytes !== 'number' ||
    !Array.isArray(body.ttlDays) ||
    typeof body.defaultTtlDays !== 'number'
  ) {
    throw new ShareError('server', response.status, 'Сервер вернул некорректную конфигурацию')
  }
  return {
    maxBytes: body.maxBytes,
    ttlDays: body.ttlDays.filter((value): value is number => typeof value === 'number'),
    defaultTtlDays: body.defaultTtlDays,
  }
}

export interface PublishInput {
  baseUrl: string
  session: Session
  ttlDays: number
  uploadToken?: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export async function publish(input: PublishInput): Promise<PublishResult> {
  const response = await request({
    baseUrl: input.baseUrl,
    path: '/api/shares',
    method: 'POST',
    body: { session: input.session, ttlDays: input.ttlDays },
    bearerToken: input.uploadToken || undefined,
    signal: input.signal,
    timeoutMs: input.timeoutMs,
    fetchImpl: input.fetchImpl,
  })

  const body = response.body as Partial<PublishResult> | undefined
  if (
    !body ||
    typeof body.id !== 'string' ||
    typeof body.url !== 'string' ||
    typeof body.expiresAt !== 'string' ||
    typeof body.deleteToken !== 'string'
  ) {
    throw new ShareError('server', response.status, 'Сервер вернул некорректный ответ')
  }
  return {
    id: body.id,
    url: body.url,
    expiresAt: body.expiresAt,
    deleteToken: body.deleteToken,
  }
}

export interface RevokeInput {
  baseUrl: string
  id: string
  deleteToken: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export async function revoke(input: RevokeInput): Promise<void> {
  try {
    await request({
      baseUrl: input.baseUrl,
      path: `/api/shares/${encodeURIComponent(input.id)}`,
      method: 'DELETE',
      bearerToken: input.deleteToken,
      signal: input.signal,
      timeoutMs: input.timeoutMs,
      fetchImpl: input.fetchImpl,
    })
  } catch (cause) {
    // Повторный отзыв уже удалённой ссылки не считается ошибкой.
    if (cause instanceof ShareError && cause.code === 'not_found') return
    throw cause
  }
}

export interface ReadSharedSessionInput {
  baseUrl: string
  id: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export async function readSharedSession(
  input: ReadSharedSessionInput,
): Promise<SharedSession> {
  const response = await request({
    baseUrl: input.baseUrl,
    path: `/api/shares/${encodeURIComponent(input.id)}`,
    signal: input.signal,
    timeoutMs: input.timeoutMs,
    fetchImpl: input.fetchImpl,
  })

  const session = response.body as Session | undefined
  if (!session || session.version !== 1 || !Array.isArray(session.events)) {
    throw new ShareError('invalid_payload', response.status, 'Публикация содержит неизвестный формат')
  }

  return {
    session,
    expiresAt: response.headers.get('x-share-expires-at'),
  }
}

export interface ListCommentsInput {
  baseUrl: string
  id: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** Читает комментарии действующей публикации. Ответ — массив, а не ошибка. */
export async function listComments(input: ListCommentsInput): Promise<Comment[]> {
  const response = await request({
    baseUrl: input.baseUrl,
    path: `/api/shares/${encodeURIComponent(input.id)}/comments`,
    signal: input.signal,
    timeoutMs: input.timeoutMs,
    fetchImpl: input.fetchImpl,
  })
  const body = response.body as { comments?: unknown } | undefined
  return coerceComments(body?.comments)
}

export interface AddCommentInput {
  baseUrl: string
  id: string
  text: string
  target: NoteTarget
  author?: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/**
 * Отправляет комментарий к публикации. Текст санитизируется теми же правилами,
 * что и остальной payload, и не может быть пустым.
 */
export async function addComment(input: AddCommentInput): Promise<Comment> {
  const text = sanitizeCommentText(normalizeCommentText(input.text))
  if (!text) throw new ShareError('invalid_payload', undefined, 'Введите текст комментария')
  const target = sanitizeCommentTarget(input.target)
  const author = input.author?.trim()

  const response = await request({
    baseUrl: input.baseUrl,
    path: `/api/shares/${encodeURIComponent(input.id)}/comments`,
    method: 'POST',
    body: { text, target, ...(author ? { author } : {}) },
    signal: input.signal,
    timeoutMs: input.timeoutMs,
    fetchImpl: input.fetchImpl,
  })

  const body = response.body as { comment?: unknown } | undefined
  const comment = coerceComment(body?.comment)
  if (!comment) {
    throw new ShareError('server', response.status, 'Сервер вернул некорректный комментарий')
  }
  return comment
}
