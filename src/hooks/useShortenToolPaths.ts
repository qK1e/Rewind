import { useCallback, useEffect, useState } from 'react'
import { readShortenToolPaths, writeShortenToolPaths } from '../lib/toolPaths'

/**
 * Общее состояние переключателя сокращения путей в tool-карточках. Изменения
 * сразу сохраняются в `localStorage`, а ошибки хранилища не мешают работе в
 * памяти текущего запуска.
 *
 * В режиме просмотра опубликованной сессии (`enabled = false`) хук не читает и
 * не пишет локальное хранилище получателя.
 */
export function useShortenToolPaths(enabled = true) {
  const [shortenPaths, setShortenPaths] = useState(() =>
    enabled ? readShortenToolPaths() : true,
  )

  useEffect(() => {
    if (!enabled) return
    writeShortenToolPaths(shortenPaths)
  }, [shortenPaths, enabled])

  const toggleShortenPaths = useCallback(() => {
    if (!enabled) return
    setShortenPaths((current) => !current)
  }, [enabled])

  return { shortenPaths, toggleShortenPaths }
}
