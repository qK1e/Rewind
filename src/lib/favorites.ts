export const FAVORITES_STORAGE_KEY = 'rewind.favorites.v1'

export interface FavoritesStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): FavoritesStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Читает сохранённые ключи `source:id`. Повреждённое значение или
 * недоступное хранилище не ломают окно: возвращается пустое множество.
 */
export function readFavorites(storage: FavoritesStorage | null = defaultStorage()): Set<string> {
  if (!storage) return new Set()
  try {
    const raw = storage.getItem(FAVORITES_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      ),
    )
  } catch {
    return new Set()
  }
}

/** Сохраняет избранное; ошибки записи оставляют работу в памяти. */
export function writeFavorites(
  favorites: ReadonlySet<string>,
  storage: FavoritesStorage | null = defaultStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...favorites].sort()))
  } catch {
    // Хранилище может быть переполнено или недоступно — избранное живёт в памяти.
  }
}

export function toggleFavorite(
  favorites: ReadonlySet<string>,
  key: string,
): Set<string> {
  const next = new Set(favorites)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}
