import { coerceNotes } from '../core/notes/notes'
import type { Note, SessionMeta } from '../core/model'

export const NOTES_STORAGE_PREFIX = 'rewind.notes.v1'

export interface NotesStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): NotesStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Ключ локального хранилища выводится из стабильной идентичности сессии.
 * Рабочая директория разделяет одноимённые универсальные сессии из разных
 * проектов; при её отсутствии остаётся предсказуемый пустой сегмент.
 */
export function notesStorageKey(
  session: Pick<SessionMeta, 'source' | 'id' | 'directory'>,
): string {
  return [
    NOTES_STORAGE_PREFIX,
    encodeURIComponent(session.source),
    encodeURIComponent(session.id),
    encodeURIComponent(session.directory ?? ''),
  ].join(':')
}

/**
 * Читает заметки сессии. Повреждённое значение, чужой формат или недоступное
 * хранилище не ломают приложение: возвращается пустой список.
 */
export function readSessionNotes(
  session: Pick<SessionMeta, 'source' | 'id' | 'directory'>,
  storage: NotesStorage | null = defaultStorage(),
): Note[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(notesStorageKey(session))
    if (!raw) return []
    return coerceNotes(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

/** Сохраняет заметки сессии; возвращает `false`, если запись не удалась. */
export function writeSessionNotes(
  session: Pick<SessionMeta, 'source' | 'id' | 'directory'>,
  notes: readonly Note[],
  storage: NotesStorage | null = defaultStorage(),
): boolean {
  if (!storage) return false
  try {
    storage.setItem(notesStorageKey(session), JSON.stringify(notes))
    return true
  } catch {
    return false
  }
}