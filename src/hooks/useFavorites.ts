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
 */
export function useFavorites() {
  const [favorites, setFavorites] = useState<Set<string>>(() => readFavorites())

  useEffect(() => {
    writeFavorites(favorites)
  }, [favorites])

  const toggleFavorite = useCallback((key: string) => {
    setFavorites((current) => toggleFavoriteKey(current, key))
  }, [])

  return { favorites, toggleFavorite }
}
