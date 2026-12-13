import {
  asString,
  isRecord,
  type Comment,
  type NoteTarget,
} from '../model'
import { noteTargetKey } from '../notes/notes'
import { pathBaseName, sanitizeSessionPath } from '../export/sessionExport'

/** Максимум символов в тексте одного комментария. */
export const MAX_COMMENT_TEXT_LENGTH = 2000
/** Максимум комментариев, которые принимаются и показываются для публикации. */
export const MAX_COMMENTS_PER_SHARE = 500
/** Максимум символов в необязательном имени комментатора. */
export const MAX_COMMENT_AUTHOR_LENGTH = 100

export function clampCommentText(text: string): string {
  return text.length > MAX_COMMENT_TEXT_LENGTH ? text.slice(0, MAX_COMMENT_TEXT_LENGTH) : text
}

/** Нормализует введённый текст: обрезает пробелы и применяет лимит длины. */
export function normalizeCommentText(text: string): string {
  return clampCommentText(text.trim())
}

function scrubHomeDirectories(text: string): string {
  return text
    .replace(/[a-zA-Z]:[\\/]Users[\\/][^\\/\s"'<>|]+/g, '~')
    .replace(/\/home\/[^/\s"'<>|]+/g, '~')
    .replace(/\/Users\/[^/\s"'<>|]+/g, '~')
}

const WINDOWS_PATH = /(?:[a-zA-Z]:[\\/]|\\\\)[^\s"'<>|]*/g
// POSIX-путь распознаём только при паре сегментов (`/foo/bar`), чтобы не
// портить обычные слова со слэшем вроде «и/или».
const POSIX_PATH = /(^|[\s"'`([])(\/[^\s"'<>|]*\/[^\s"'<>|]*)/g

/**
 * Санитизирует текст комментария по тем же правилам, что и остальной payload:
 * домашние каталоги сворачиваются в `~`, локальные абсолютные пути — до имени
 * файла. Сессия и её данные при этом не меняются.
 */
export function sanitizeCommentText(text: string): string {
  let result = scrubHomeDirectories(text)
  result = result.replace(WINDOWS_PATH, (token) => pathBaseName(token))
  result = result.replace(POSIX_PATH, (_match, prefix: string, absolute: string) =>
    `${prefix}${pathBaseName(absolute)}`,
  )
  return result
}

/** Санитизирует цель комментария: путь изменения приводится к переносимому виду. */
export function sanitizeCommentTarget(target: NoteTarget): NoteTarget {
  if (target.kind === 'change') {
    return { kind: 'change', eventId: target.eventId, path: sanitizeSessionPath(target.path) }
  }
  return { kind: 'step', eventId: target.eventId }
}

/** Стабильный ключ цели комментария в интерфейсе. */
export function commentKey(comment: Comment): string {
  return noteTargetKey(comment.target)
}

function coerceTarget(value: unknown): NoteTarget | null {
  if (!isRecord(value)) return null
  const eventId = asString(value.eventId)
  if (!eventId) return null
  if (value.kind === 'step') return { kind: 'step', eventId }
  if (value.kind === 'change') {
    const path = asString(value.path)
    if (!path) return null
    return { kind: 'change', eventId, path }
  }
  return null
}

function coerceCreatedAt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return 0
}

/** Приводит одну запись комментария из ответа сервиса к модели `Comment`. */
export function coerceComment(value: unknown): Comment | null {
  if (!isRecord(value)) return null
  const id = asString(value.id)
  const target = coerceTarget(value.target)
  const text = normalizeCommentText(asString(value.text))
  if (!id || !target || !text) return null
  const createdAt = coerceCreatedAt(value.createdAt)
  const author = asString(value.author).trim().slice(0, MAX_COMMENT_AUTHOR_LENGTH)
  return {
    id,
    target,
    text,
    createdAt,
    ...(author ? { author } : {}),
  }
}

/**
 * Читает комментарии из ответа share-сервиса. Битые записи пропускаются, текст
 * обрезается по лимиту, дубликаты по `id` схлопываются.
 */
export function coerceComments(value: unknown): Comment[] {
  if (!Array.isArray(value)) return []
  const byId = new Map<string, Comment>()
  for (const item of value) {
    const comment = coerceComment(item)
    if (!comment) continue
    byId.set(comment.id, comment)
  }
  return [...byId.values()]
    .sort((left, right) => left.createdAt - right.createdAt)
    .slice(0, MAX_COMMENTS_PER_SHARE)
}

export function stepComments(comments: readonly Comment[], eventId: string): Comment[] {
  return comments.filter(
    (comment) => comment.target.kind === 'step' && comment.target.eventId === eventId,
  )
}

export function changeComments(
  comments: readonly Comment[],
  eventId: string,
  path: string | null,
): Comment[] {
  if (!path) return []
  return comments.filter(
    (comment) =>
      comment.target.kind === 'change' &&
      comment.target.eventId === eventId &&
      comment.target.path === path,
  )
}

/** Число комментариев по каждому файлу, агрегированное по всем изменениям сессии. */
export function fileCommentCounts(comments: readonly Comment[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const comment of comments) {
    if (comment.target.kind !== 'change') continue
    counts.set(comment.target.path, (counts.get(comment.target.path) ?? 0) + 1)
  }
  return counts
}

/** Число комментариев по каждому шагу: и комментарии шага, и комментарии изменений. */
export function commentStepCounts(comments: readonly Comment[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const comment of comments) {
    counts.set(comment.target.eventId, (counts.get(comment.target.eventId) ?? 0) + 1)
  }
  return counts
}
