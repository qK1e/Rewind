export const DEFAULT_SESSION_TITLE = 'Untitled session'
const MAX_TITLE_LENGTH = 200
export const MAX_COMMENT_AUTHOR_LENGTH = 100

export interface PublishRequestValue {
  session: Record<string, unknown>
  ttlDays: number
  title: string
}

export type PublishValidation =
  | { ok: true; value: PublishRequestValue }
  | { ok: false; code: 'invalid_payload' | 'unsupported_version' | 'invalid_ttl'; message: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Проверяет тело публикации: объект `session.v1` с массивом событий и
 * поддерживаемый срок жизни. Ничего не сохраняет.
 */
export function validatePublishBody(
  body: unknown,
  options: { ttlDays: readonly number[]; defaultTtlDays: number },
): PublishValidation {
  if (!isPlainObject(body)) {
    return { ok: false, code: 'invalid_payload', message: 'Тело запроса должно быть объектом' }
  }

  const session = body.session
  if (!isPlainObject(session)) {
    return { ok: false, code: 'invalid_payload', message: 'Поле session должно быть объектом' }
  }

  if (session.version !== 1) {
    return {
      ok: false,
      code: 'unsupported_version',
      message: 'Поддерживается только версия session.v1',
    }
  }

  if (!Array.isArray(session.events)) {
    return { ok: false, code: 'invalid_payload', message: 'Поле session.events должно быть массивом' }
  }

  // Заметки — необязательное расширение: payload без них остаётся валидным,
  // а при наличии поле должно быть массивом, чтобы не ломать чтение формы.
  if (session.notes !== undefined && !Array.isArray(session.notes)) {
    return { ok: false, code: 'invalid_payload', message: 'Поле session.notes должно быть массивом' }
  }

  const requestedTtl = body.ttlDays ?? options.defaultTtlDays
  if (
    typeof requestedTtl !== 'number' ||
    !Number.isInteger(requestedTtl) ||
    !options.ttlDays.includes(requestedTtl)
  ) {
    return {
      ok: false,
      code: 'invalid_ttl',
      message: `Допустимые сроки жизни: ${options.ttlDays.join(', ')} дней`,
    }
  }

  const rawTitle = session.title
  const title =
    typeof rawTitle === 'string' && rawTitle.trim()
      ? rawTitle.trim().slice(0, MAX_TITLE_LENGTH)
      : DEFAULT_SESSION_TITLE

  return { ok: true, value: { session, ttlDays: requestedTtl, title } }
}

export type CommentTarget =
  | { kind: 'step'; eventId: string }
  | { kind: 'change'; eventId: string; path: string }

export interface CommentRequestValue {
  text: string
  target: CommentTarget
  author?: string
}

export type CommentValidation =
  | { ok: true; value: CommentRequestValue }
  | { ok: false; code: 'invalid_payload'; message: string }

function coerceCommentTarget(value: unknown): CommentTarget | null {
  if (!isPlainObject(value)) return null
  const eventId = typeof value.eventId === 'string' ? value.eventId.trim() : ''
  if (!eventId) return null
  if (value.kind === 'step') return { kind: 'step', eventId }
  if (value.kind === 'change') {
    const path = typeof value.path === 'string' ? value.path.trim() : ''
    if (!path) return null
    return { kind: 'change', eventId, path }
  }
  return null
}

/**
 * Проверяет тело добавления комментария: непустой текст в пределах лимита и
 * корректная цель. Ничего не сохраняет.
 */
export function validateCommentBody(
  body: unknown,
  options: { maxLength: number },
): CommentValidation {
  if (!isPlainObject(body)) {
    return { ok: false, code: 'invalid_payload', message: 'Тело запроса должно быть объектом' }
  }

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) {
    return { ok: false, code: 'invalid_payload', message: 'Текст комментария не может быть пустым' }
  }
  if (text.length > options.maxLength) {
    return {
      ok: false,
      code: 'invalid_payload',
      message: `Текст комментария длиннее ${options.maxLength} символов`,
    }
  }

  const target = coerceCommentTarget(body.target)
  if (!target) {
    return { ok: false, code: 'invalid_payload', message: 'Некорректная цель комментария' }
  }

  const rawAuthor = typeof body.author === 'string' ? body.author.trim() : ''
  const author = rawAuthor ? rawAuthor.slice(0, MAX_COMMENT_AUTHOR_LENGTH) : undefined

  return { ok: true, value: { text, target, ...(author ? { author } : {}) } }
}
