import { asNumber, asString, isRecord, type Note, type NoteTarget } from '../model'

/** Максимум заметок, которые хранятся и показываются для одной сессии. */
export const MAX_NOTES_PER_SESSION = 500
/** Максимум символов в тексте одной заметки. */
export const MAX_NOTE_TEXT_LENGTH = 2000

export function noteTargetKey(target: NoteTarget): string {
  return target.kind === 'step'
    ? `step:${target.eventId}`
    : `change:${target.eventId}:${target.path}`
}

/** Стабильный ключ цели, по которому заметка ищется в интерфейсе. */
export function noteKey(note: Note): string {
  return noteTargetKey(note.target)
}

export function clampNoteText(text: string): string {
  return text.length > MAX_NOTE_TEXT_LENGTH ? text.slice(0, MAX_NOTE_TEXT_LENGTH) : text
}

/** Нормализует введённый текст: обрезает пробелы и применяет лимит длины. */
export function normalizeNoteText(text: string): string {
  return clampNoteText(text.trim())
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

function coerceNote(value: unknown): Note | null {
  if (!isRecord(value)) return null
  const id = asString(value.id)
  const target = coerceTarget(value.target)
  const text = normalizeNoteText(asString(value.text))
  if (!id || !target || !text) return null
  const createdAt = asNumber(value.createdAt)
  const updatedAt = Math.max(createdAt, asNumber(value.updatedAt, createdAt))
  return { id, target, text, createdAt, updatedAt }
}

/**
 * Читает заметки из внешнего payload. Битые записи пропускаются, текст
 * обрезается по лимиту, дубликаты по `id` схлопываются в более свежую запись.
 */
export function coerceNotes(value: unknown): Note[] {
  if (!Array.isArray(value)) return []
  const byId = new Map<string, Note>()
  for (const item of value) {
    const note = coerceNote(item)
    if (!note) continue
    const previous = byId.get(note.id)
    if (!previous || note.updatedAt >= previous.updatedAt) byId.set(note.id, note)
  }
  return [...byId.values()]
    .sort((left, right) => left.createdAt - right.createdAt)
    .slice(0, MAX_NOTES_PER_SESSION)
}

/** Объединяет заметки payload и локального хранилища, побеждает более свежая. */
export function mergeNotes(base: readonly Note[], local: readonly Note[]): Note[] {
  const byId = new Map<string, Note>()
  for (const note of base) byId.set(note.id, note)
  for (const note of local) {
    const previous = byId.get(note.id)
    if (!previous || note.updatedAt >= previous.updatedAt) byId.set(note.id, note)
  }
  return [...byId.values()]
    .sort((left, right) => left.createdAt - right.createdAt)
    .slice(0, MAX_NOTES_PER_SESSION)
}

export function stepNotes(notes: readonly Note[], eventId: string): Note[] {
  return notes.filter(
    (note) => note.target.kind === 'step' && note.target.eventId === eventId,
  )
}

export function changeNotes(
  notes: readonly Note[],
  eventId: string,
  path: string | null,
): Note[] {
  if (!path) return []
  return notes.filter(
    (note) =>
      note.target.kind === 'change' &&
      note.target.eventId === eventId &&
      note.target.path === path,
  )
}

/** Число заметок по каждому файлу, агрегированное по всем изменениям сессии. */
export function fileNoteCounts(notes: readonly Note[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const note of notes) {
    if (note.target.kind !== 'change') continue
    counts.set(note.target.path, (counts.get(note.target.path) ?? 0) + 1)
  }
  return counts
}

/** Число заметок по каждому шагу: и заметки шага, и заметки изменений. */
export function stepNoteCounts(notes: readonly Note[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const note of notes) {
    counts.set(note.target.eventId, (counts.get(note.target.eventId) ?? 0) + 1)
  }
  return counts
}

/** Создаёт новую заметку с локальным идентификатором. */
export function createNote(
  target: NoteTarget,
  text: string,
  now: number = Date.now(),
): Note | null {
  const normalized = normalizeNoteText(text)
  if (!normalized) return null
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
  return {
    id: `note-${now.toString(36)}-${random}`,
    target,
    text: normalized,
    createdAt: now,
    updatedAt: now,
  }
}