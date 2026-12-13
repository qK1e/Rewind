import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import path from 'node:path'
import { SUPPORTED_TTL_DAYS, type ShareConfig } from './config.js'
import {
  generateCommentId,
  generateDeleteToken,
  generateShareId,
  hashDeleteToken,
  isValidShareId,
  verifyDeleteToken,
} from './ids.js'
import { stdoutLogger, type RequestLogger } from './logger.js'
import { RateLimiter } from './rateLimit.js'
import { EXPIRED_RETENTION_MS, ShareStore, type StoredComment } from './storage.js'
import { bearerToken, tokensMatch } from './tokens.js'
import { validateCommentBody, validatePublishBody } from './validate.js'

const DAY_MS = 24 * 60 * 60 * 1_000
const HOUR_MS = 60 * 60 * 1_000
const SWEEP_INTERVAL_MS = HOUR_MS
/** Отдельный небольшой лимит тела для публичного write-эндпоинта комментариев. */
const COMMENT_MAX_BYTES = 128 * 1024

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

export interface ShareServerOptions {
  store?: ShareStore
  logger?: RequestLogger
  now?: () => number
  /** 0 отключает фоновую очистку (используется в тестах). */
  sweepIntervalMs?: number
}

export interface ShareServer {
  server: Server
  store: ShareStore
  close: () => Promise<void>
}

function baseHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  }
}

function sendBuffer(
  res: ServerResponse,
  method: string,
  status: number,
  body: Buffer,
  headers: Record<string, string>,
): void {
  res.writeHead(status, {
    ...baseHeaders(),
    'Content-Length': String(body.byteLength),
    ...headers,
  })
  if (method === 'HEAD') res.end()
  else res.end(body)
}

function sendJson(
  res: ServerResponse,
  method: string,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(body)
  sendBuffer(res, method, status, Buffer.from(text, 'utf8'), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
}

function sendError(
  res: ServerResponse,
  method: string,
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): void {
  sendJson(res, method, status, { error: { code, message } }, headers)
}

function sendText(
  res: ServerResponse,
  method: string,
  status: number,
  text: string,
  headers: Record<string, string> = {},
): void {
  sendBuffer(res, method, status, Buffer.from(text, 'utf8'), {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
}

function originAllowed(config: ShareConfig, origin: string | undefined): boolean {
  if (!origin) return false
  if (config.allowedOrigins.includes(origin)) return true
  // Просмотр и комментарии обслуживаются тем же сервисом: запросы со страницы
  // самой публикации должны проходить без отдельной записи в allowedOrigins.
  try {
    return new URL(config.publicUrl).origin === origin
  } catch {
    return false
  }
}

function applyCors(
  config: ShareConfig,
  req: IncomingMessage,
  res: ServerResponse,
): 'ok' | 'forbidden' {
  const origin = req.headers.origin
  if (originAllowed(config, origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin as string)
    res.setHeader('Vary', 'Origin')
    return 'ok'
  }
  const stateChanging = req.method === 'POST' || req.method === 'DELETE'
  return stateChanging && origin ? 'forbidden' : 'ok'
}

function handlePreflight(
  config: ShareConfig,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  const origin = req.headers.origin
  if (!originAllowed(config, origin)) {
    sendError(res, req.method ?? 'OPTIONS', 403, 'origin_not_allowed', 'Источник не разрешён')
    return
  }
  res.writeHead(204, {
    ...baseHeaders(),
    'Access-Control-Allow-Origin': origin as string,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  })
  res.end()
}

async function readBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<{ ok: true; body: Buffer } | { ok: false }> {
  const chunks: Buffer[] = []
  let size = 0
  let tooLarge = false

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > maxBytes) {
      tooLarge = true
      chunks.length = 0
      continue
    }
    if (!tooLarge) chunks.push(buffer)
  }

  if (tooLarge) return { ok: false }
  return { ok: true, body: Buffer.concat(chunks) }
}

function clientIp(req: IncomingMessage, config: ShareConfig): string {
  if (config.trustProxy) {
    const forwarded = req.headers['x-forwarded-for']
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
    const first = value?.split(',')[0]?.trim()
    if (first) return first
  }
  return req.socket.remoteAddress ?? 'unknown'
}

interface RequestContext {
  config: ShareConfig
  store: ShareStore
  limiter: RateLimiter
  commentLimiter: RateLimiter
  now: () => number
}

async function handlePublish(
  context: RequestContext,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const { config, store, limiter, now } = context
  const method = req.method ?? 'POST'

  if (!limiter.take(clientIp(req, config), now())) {
    sendError(res, method, 429, 'rate_limited', 'Слишком много публикаций, попробуйте позже', {
      'Retry-After': String(Math.ceil(config.rateWindowMs / 1_000)),
    })
    return
  }

  if (config.uploadToken) {
    const provided = bearerToken(req.headers.authorization)
    if (!provided || !tokensMatch(provided, config.uploadToken)) {
      sendError(res, method, 401, 'unauthorized', 'Требуется токен публикации')
      return
    }
  }

  const declaredLength = Number(req.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > config.maxBytes) {
    req.resume()
    sendError(res, method, 413, 'payload_too_large', 'Сессия превышает допустимый размер')
    return
  }

  const body = await readBody(req, config.maxBytes)
  if (!body.ok) {
    sendError(res, method, 413, 'payload_too_large', 'Сессия превышает допустимый размер')
    return
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(body.body.toString('utf8'))
  } catch {
    sendError(res, method, 400, 'invalid_payload', 'Тело запроса не является корректным JSON')
    return
  }

  const validation = validatePublishBody(parsed, {
    ttlDays: SUPPORTED_TTL_DAYS,
    defaultTtlDays: config.defaultTtlDays,
  })
  if (!validation.ok) {
    sendError(res, method, 400, validation.code, validation.message)
    return
  }

  const { session, ttlDays, title } = validation.value
  const payload = JSON.stringify(session)
  const id = generateShareId()
  const deleteToken = generateDeleteToken()
  const createdAt = now()
  const expiresAt = createdAt + ttlDays * DAY_MS

  await store.save(payload, {
    id,
    createdAt,
    expiresAt,
    size: Buffer.byteLength(payload, 'utf8'),
    title,
    deleteTokenHash: hashDeleteToken(deleteToken),
  })

  sendJson(
    res,
    method,
    201,
    {
      id,
      url: `${config.publicUrl}/s/${id}`,
      expiresAt: new Date(expiresAt).toISOString(),
      deleteToken,
    },
    { 'Access-Control-Expose-Headers': 'X-Share-Expires-At' },
  )
}

async function handleRead(
  context: RequestContext,
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
): Promise<void> {
  const method = req.method ?? 'GET'
  const meta = await context.store.readMeta(id)
  if (!meta) {
    sendError(res, method, 404, 'not_found', 'Публикация не найдена')
    return
  }
  if (meta.expiresAt <= context.now()) {
    sendError(res, method, 410, 'expired', 'Срок действия ссылки истёк')
    return
  }

  const payload = await context.store.readPayload(id)
  if (payload === null) {
    sendError(res, method, 404, 'not_found', 'Публикация не найдена')
    return
  }

  sendBuffer(res, method, 200, Buffer.from(payload, 'utf8'), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Share-Expires-At': new Date(meta.expiresAt).toISOString(),
  })
}

async function handleRevoke(
  context: RequestContext,
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
): Promise<void> {
  const method = req.method ?? 'DELETE'
  const meta = await context.store.readMeta(id)
  if (!meta) {
    sendError(res, method, 404, 'not_found', 'Публикация не найдена')
    return
  }

  const token = bearerToken(req.headers.authorization)
  if (!token || !verifyDeleteToken(token, meta.deleteTokenHash)) {
    sendError(res, method, 401, 'unauthorized', 'Неверный секрет отзыва')
    return
  }

  await context.store.delete(id)
  res.writeHead(204, baseHeaders())
  res.end()
}

async function findActivePublication(
  context: RequestContext,
  res: ServerResponse,
  method: string,
  id: string,
): Promise<boolean> {
  const meta = await context.store.readMeta(id)
  if (!meta) {
    sendError(res, method, 404, 'not_found', 'Публикация не найдена')
    return false
  }
  if (meta.expiresAt <= context.now()) {
    sendError(res, method, 410, 'expired', 'Срок действия ссылки истёк')
    return false
  }
  return true
}

async function readCommentBody(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
): Promise<{ ok: true; parsed: unknown } | { ok: false }> {
  const body = await readBody(req, COMMENT_MAX_BYTES)
  if (!body.ok) {
    sendError(res, method, 413, 'payload_too_large', 'Комментарий превышает допустимый размер')
    return { ok: false }
  }
  try {
    return { ok: true, parsed: JSON.parse(body.body.toString('utf8')) }
  } catch {
    sendError(res, method, 400, 'invalid_payload', 'Тело запроса не является корректным JSON')
    return { ok: false }
  }
}

async function handleListComments(
  context: RequestContext,
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
): Promise<void> {
  const method = req.method ?? 'GET'
  if (!(await findActivePublication(context, res, method, id))) return
  const comments = await context.store.readComments(id)
  sendJson(res, method, 200, { comments })
}

async function handleAddComment(
  context: RequestContext,
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
): Promise<void> {
  const { config, store, commentLimiter, now } = context
  const method = req.method ?? 'POST'

  if (!commentLimiter.take(clientIp(req, config), now())) {
    sendError(res, method, 429, 'rate_limited', 'Слишком много комментариев, попробуйте позже', {
      'Retry-After': String(Math.ceil(config.rateWindowMs / 1_000)),
    })
    return
  }

  if (!(await findActivePublication(context, res, method, id))) return

  const body = await readCommentBody(req, res, method)
  if (!body.ok) return

  const validation = validateCommentBody(body.parsed, { maxLength: config.maxCommentLength })
  if (!validation.ok) {
    sendError(res, method, 400, validation.code, validation.message)
    return
  }

  const { text, target, author } = validation.value
  const comment: StoredComment = {
    id: generateCommentId(),
    target,
    text,
    createdAt: now(),
    ...(author ? { author } : {}),
  }

  const result = await store.appendComment(id, comment, config.maxCommentsPerShare)
  if (result === 'limit') {
    sendError(res, method, 409, 'comment_limit', 'Достигнут лимит комментариев для этой ссылки')
    return
  }

  sendJson(res, method, 201, { comment })
}

async function serveStatic(
  config: ShareConfig,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<void> {
  const method = req.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    sendError(res, method, 405, 'method_not_allowed', 'Метод не поддерживается')
    return
  }

  let relative: string | null = null
  let cacheControl = 'no-store'

  if (pathname === '/') {
    relative = 'index.html'
  } else {
    const shareMatch = /^\/s\/([^/]+)$/.exec(pathname)
    if (shareMatch) {
      if (!isValidShareId(shareMatch[1])) {
        sendText(res, method, 404, 'Not found')
        return
      }
      relative = 'index.html'
    } else if (pathname.startsWith('/assets/')) {
      relative = decodeURIComponent(pathname.slice(1))
      cacheControl = 'public, max-age=31536000, immutable'
    } else if (/^\/[^/]+\.[a-z0-9]+$/i.test(pathname)) {
      relative = decodeURIComponent(pathname.slice(1))
    }
  }

  if (!relative) {
    sendText(res, method, 404, 'Not found')
    return
  }

  const root = path.resolve(config.staticDir)
  const filePath = path.resolve(root, relative)
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    sendText(res, method, 404, 'Not found')
    return
  }

  let data: Buffer
  try {
    data = await readFile(filePath)
  } catch {
    if (relative === 'index.html') {
      sendText(res, method, 503, 'Frontend build not found')
      return
    }
    sendText(res, method, 404, 'Not found')
    return
  }

  const extension = path.extname(filePath).toLowerCase()
  const headers: Record<string, string> = {
    'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
    'Cache-Control': cacheControl,
  }
  if (extension === '.html') headers['Content-Security-Policy'] = CSP

  sendBuffer(res, method, 200, data, headers)
}

/**
 * Создаёт HTTP-сервер share-сервиса. Хранилище инициализируется до возврата,
 * поэтому каталог данных проверяется на старте.
 */
export async function createShareServer(
  config: ShareConfig,
  options: ShareServerOptions = {},
): Promise<ShareServer> {
  const store = options.store ?? new ShareStore(config.dataDir)
  if (!options.store) await store.init()

  const now = options.now ?? Date.now
  const logger = options.logger ?? stdoutLogger
  const limiter = new RateLimiter(config.rateLimit, config.rateWindowMs)
  const commentLimiter = new RateLimiter(config.commentRateLimit, config.rateWindowMs)
  const context: RequestContext = { config, store, limiter, commentLimiter, now }

  const server = createServer((req, res) => {
    const started = performance.now()
    const url = new URL(req.url ?? '/', 'http://share.local')
    const method = req.method ?? 'GET'
    let logId: string | undefined

    const run = async () => {
      const cors = applyCors(config, req, res)
      if (cors === 'forbidden') {
        sendError(res, method, 403, 'origin_not_allowed', 'Источник не разрешён')
        return
      }

      if (method === 'OPTIONS') {
        handlePreflight(config, req, res)
        return
      }

      if (url.pathname === '/healthz') {
        sendJson(res, method, 200, { status: 'ok' })
        return
      }

      if (url.pathname === '/api/config') {
        sendJson(res, method, 200, {
          maxBytes: config.maxBytes,
          ttlDays: SUPPORTED_TTL_DAYS,
          defaultTtlDays: config.defaultTtlDays,
          maxCommentLength: config.maxCommentLength,
          maxCommentsPerShare: config.maxCommentsPerShare,
        })
        return
      }

      const commentsMatch = /^\/api\/shares\/([^/]+)\/comments$/.exec(url.pathname)
      if (commentsMatch) {
        logId = commentsMatch[1]
        if (method === 'GET') {
          await handleListComments(context, req, res, logId)
          return
        }
        if (method === 'POST') {
          await handleAddComment(context, req, res, logId)
          return
        }
        sendError(res, method, 405, 'method_not_allowed', 'Метод не поддерживается')
        return
      }

      const shareMatch = /^\/api\/shares(?:\/([^/]+))?$/.exec(url.pathname)
      if (shareMatch) {
        logId = shareMatch[1]
        if (!logId && method === 'POST') {
          await handlePublish(context, req, res)
          return
        }
        if (logId && method === 'GET') {
          await handleRead(context, req, res, logId)
          return
        }
        if (logId && method === 'DELETE') {
          await handleRevoke(context, req, res, logId)
          return
        }
        sendError(res, method, 405, 'method_not_allowed', 'Метод не поддерживается')
        return
      }

      if (url.pathname.startsWith('/api/')) {
        sendError(res, method, 404, 'not_found', 'Маршрут не найден')
        return
      }

      await serveStatic(config, req, res, url.pathname)
    }

    void run()
      .catch(() => {
        if (!res.headersSent) {
          sendError(res, method, 500, 'internal_error', 'Внутренняя ошибка сервера')
        } else {
          res.end()
        }
      })
      .finally(() => {
        logger({
          method,
          path: url.pathname,
          status: res.statusCode,
          durationMs: Math.round(performance.now() - started),
          ...(logId ? { id: logId } : {}),
        })
      })
  })

  let sweepTimer: NodeJS.Timeout | undefined
  const sweepInterval = options.sweepIntervalMs ?? SWEEP_INTERVAL_MS
  if (sweepInterval > 0) {
    sweepTimer = setInterval(() => {
      void store.sweep(now(), EXPIRED_RETENTION_MS).catch(() => undefined)
      limiter.cleanup(now())
      commentLimiter.cleanup(now())
    }, sweepInterval)
    sweepTimer.unref()
  }

  return {
    server,
    store,
    close: async () => {
      if (sweepTimer) clearInterval(sweepTimer)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
