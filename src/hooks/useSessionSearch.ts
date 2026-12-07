import { useEffect, useState } from 'react'
import type { Replay } from '../core/engine/replay'
import {
  buildSearchIndex,
  type SessionSearchIndex,
} from '../core/search/sessionSearch'

interface SearchIndexState {
  index: SessionSearchIndex | null
  building: boolean
}

/**
 * Строит поисковый индекс вне критического пути: в idle-время, с отменой при
 * смене сессии. Пока индекс не готов, возвращает `building: true`.
 */
export function useSessionSearch(replay: Replay | null): SearchIndexState {
  const [state, setState] = useState<SearchIndexState>({ index: null, building: false })

  useEffect(() => {
    if (!replay) {
      setState({ index: null, building: false })
      return
    }

    let cancelled = false
    setState({ index: null, building: true })

    const build = () => {
      if (cancelled) return
      setState({ index: buildSearchIndex(replay), building: false })
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(build, { timeout: 1000 })
      return () => {
        cancelled = true
        window.cancelIdleCallback(handle)
      }
    }

    const handle = window.setTimeout(build, 0)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [replay])

  return state
}
