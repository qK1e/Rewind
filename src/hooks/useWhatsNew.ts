import { useCallback, useEffect, useState } from 'react'
import type { ChangelogEntry } from '../lib/changelog'
import {
  readLastSeenVersion,
  rememberLastSeenVersion,
  selectWhatsNew,
} from '../lib/lastSeenVersion'

/**
 * Одноразовый показ изменений после обновления. Версия запоминается после
 * монтирования, поэтому перезапуск не показывает диалог снова.
 */
export function useWhatsNew(currentVersion: string, entries: ChangelogEntry[]) {
  const [pending, setPending] = useState<ChangelogEntry[] | null>(() => {
    const selected = selectWhatsNew(entries, readLastSeenVersion(), currentVersion)
    return selected.length > 0 ? selected : null
  })

  useEffect(() => {
    rememberLastSeenVersion(currentVersion)
  }, [currentVersion])

  const dismiss = useCallback(() => {
    setPending(null)
  }, [])

  return { entries: pending, dismiss }
}
