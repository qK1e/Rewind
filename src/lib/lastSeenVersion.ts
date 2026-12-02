import { entriesBetween, type ChangelogEntry } from './changelog'

export const LAST_SEEN_VERSION_KEY = 'rewind.lastSeenVersion.v1'

export interface VersionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface WhatsNewPlan {
  entries: ChangelogEntry[]
  previous: string | null
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

function defaultStorage(): VersionStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

/** Последняя просмотренная версия; повреждённое значение считается отсутствующим. */
export function readLastSeenVersion(
  storage: VersionStorage | null = defaultStorage(),
): string | null {
  try {
    const raw = storage?.getItem(LAST_SEEN_VERSION_KEY) ?? null
    return raw && VERSION_PATTERN.test(raw) ? raw : null
  } catch {
    return null
  }
}

/** Запоминает версию; недоступное хранилище не мешает показу заметок. */
export function rememberLastSeenVersion(
  version: string,
  storage: VersionStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(LAST_SEEN_VERSION_KEY, version)
  } catch {
    // Настройки могут быть недоступны; диалог всё равно показывается.
  }
}

export function selectWhatsNew(
  entries: ChangelogEntry[],
  previous: string | null,
  currentVersion: string,
): ChangelogEntry[] {
  return entriesBetween(entries, previous, currentVersion)
}

/**
 * Выбирает секции changelog, которые пользователь ещё не видел, и запоминает
 * текущую версию.
 */
export function planWhatsNew(
  entries: ChangelogEntry[],
  currentVersion: string,
  storage: VersionStorage | null = defaultStorage(),
): WhatsNewPlan {
  const previous = readLastSeenVersion(storage)
  const relevant = selectWhatsNew(entries, previous, currentVersion)
  rememberLastSeenVersion(currentVersion, storage)
  return { entries: relevant, previous }
}
