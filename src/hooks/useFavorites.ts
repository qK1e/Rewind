import { useCallback, useEffect, useState } from 'react'
import {
  readFavorites,
  toggleFavorite as toggleFavoriteKey,
  writeFavorites,
} from '../lib/favorites'

/**
 * Общее состояние избранного для окна выбора сессии и заголовка открытой
 * сессии. Изменения сразу сохраняются в `localStorage`, а ошибки хранилища
 * не мешают работе в памяти текущего запуска.
 *
 * В режиме просмотра опубликованной сессии (`enabled = false`) хук не читает
 * и не пишет локальное хранилище получателя.
 */
export function useFavorites(enabled = true) {
  const [favorites, setFavorites] = useState<Set<string>>(() =>
    enabled ? readFavorites() : new Set<string>(),
  )

  useEffect(() => {
    if (!enabled) return
    writeFavorites(favorites)
  }, [favorites, enabled])

  const toggleFavorite = useCallback(
    (key: string) => {
      if (!enabled) return
      setFavorites((current) => toggleFavoriteKey(current, key))
    },
    [enabled],
  )

  return { favorites, toggleFavorite }
}
