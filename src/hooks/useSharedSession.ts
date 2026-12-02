import { useCallback, useEffect, useState } from 'react'
import type { PreparedSession } from '../core/pipeline/protocol'
import {
  ShareError,
  readSharedSession,
  type ReadSharedSessionInput,
  type SharedSession,
} from '../core/share/client'
import { isAbortError, prepare } from '../core/pipeline/client'
import { shareViewerBaseUrl } from '../lib/shareRoute'

export type SharedSessionState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; prepared: PreparedSession; expiresAt: string | null }
  | { kind: 'not_found' }
  | { kind: 'expired' }
  | { kind: 'invalid' }
  | { kind: 'network'; message: string }

export interface UseSharedSessionOptions {
  read?: (input: ReadSharedSessionInput) => Promise<SharedSession>
  prepare?: typeof prepare
  origin?: string
}

function networkMessage(cause: unknown): string {
  if (cause instanceof ShareError) return cause.message
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Загружает опубликованную сессию и готовит её тем же pipeline, что и
 * локальную. Повторный запрос запускается через `retry`.
 */
export function useSharedSession(
  shareId: string | null,
  options: UseSharedSessionOptions = {},
) {
  const read = options.read ?? readSharedSession
  const prepareSession = options.prepare ?? prepare
  const origin = options.origin ?? shareViewerBaseUrl()

  const [state, setState] = useState<SharedSessionState>(() =>
    shareId ? { kind: 'loading' } : { kind: 'idle' },
  )
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!shareId) return
    const controller = new AbortController()

    void (async () => {
      try {
        const shared = await read({ baseUrl: origin, id: shareId, signal: controller.signal })
        const prepared = await prepareSession(
          { kind: 'session', session: shared.session },
          controller.signal,
        )
        if (controller.signal.aborted) return
        setState({ kind: 'ready', prepared, expiresAt: shared.expiresAt })
      } catch (cause) {
        if (controller.signal.aborted || isAbortError(cause)) return
        if (cause instanceof ShareError) {
          if (cause.code === 'not_found') {
            setState({ kind: 'not_found' })
            return
          }
          if (cause.code === 'expired') {
            setState({ kind: 'expired' })
            return
          }
          if (cause.code === 'invalid_payload' || cause.code === 'unsupported_version') {
            setState({ kind: 'invalid' })
            return
          }
        }
        setState({ kind: 'network', message: networkMessage(cause) })
      }
    })()

    return () => controller.abort()
  }, [shareId, attempt, origin, read, prepareSession])

  const retry = useCallback(() => {
    setState({ kind: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  return { state, retry }
}
