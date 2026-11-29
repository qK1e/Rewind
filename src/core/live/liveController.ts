import type { LiveClient } from '../pipeline/liveClient'
import { LiveSourceError, type LiveSessionSource, type LiveUpdate } from './types'

export type LiveStatus = 'off' | 'connecting' | 'live' | 'idle' | 'error'

export interface LiveVisibility {
  isVisible(): boolean
  subscribe(listener: (visible: boolean) => void): () => void
}

export interface LivePollerOptions {
  source: LiveSessionSource
  client: Pick<LiveClient, 'poll'>
  onUpdate: (update: LiveUpdate) => void
  onStatus: (status: Exclude<LiveStatus, 'off'>, message?: string | null) => void
  /** Вызывается при необратимой остановке слежения (перезапись/исчезновение). */
  onStopped?: (error: LiveSourceError) => void
  now?: () => number
  schedule?: (task: () => void, delay: number) => unknown
  cancel?: (handle: unknown) => void
  visibility?: LiveVisibility
  pollIntervalMs?: number
  idleIntervalMs?: number
  idleAfterMs?: number
  maxBackoffMs?: number
}

export interface LivePoller {
  start(): void
  stop(): void
  dispose(): void
  pollOnce(): Promise<void>
}

export function browserVisibility(): LiveVisibility {
  if (typeof document === 'undefined') {
    return { isVisible: () => true, subscribe: () => () => {} }
  }
  return {
    isVisible: () => document.visibilityState !== 'hidden',
    subscribe(listener) {
      const handle = () => listener(document.visibilityState !== 'hidden')
      document.addEventListener('visibilitychange', handle)
      return () => document.removeEventListener('visibilitychange', handle)
    },
  }
}

/**
 * Цикл опроса live-источника. Опросы не пересекаются: следующий запускается
 * только после завершения предыдущего. При скрытом окне цикл приостанавливается,
 * ошибки дают экспоненциальную задержку, источник без изменений — больший интервал.
 */
export function createLivePoller(options: LivePollerOptions): LivePoller {
  const pollIntervalMs = options.pollIntervalMs ?? 1_000
  const idleIntervalMs = options.idleIntervalMs ?? 5_000
  const idleAfterMs = options.idleAfterMs ?? 60_000
  const maxBackoffMs = options.maxBackoffMs ?? 10_000
  const now = options.now ?? (() => Date.now())
  const scheduleFn =
    options.schedule ?? ((task: () => void, delay: number) => setTimeout(task, delay))
  const cancelFn =
    options.cancel ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  let stopped = true
  let hidden = false
  let timer: unknown = null
  let backoff = pollIntervalMs
  let lastFingerprint: string | null = null
  let lastChangeAt = 0
  let unsubscribe: (() => void) | null = null

  const clearTimer = (): void => {
    if (timer !== null) {
      cancelFn(timer)
      timer = null
    }
  }

  const schedule = (delay: number): void => {
    if (stopped) return
    clearTimer()
    timer = scheduleFn(() => {
      timer = null
      void pollOnce()
    }, delay)
  }

  const stop = (): void => {
    stopped = true
    clearTimer()
    unsubscribe?.()
    unsubscribe = null
    hidden = false
  }

  const pollOnce = async (): Promise<void> => {
    if (stopped) return
    if (hidden) return

    try {
      const version = await options.source.probe()
      if (stopped) return

      if (version.fingerprint === lastFingerprint) {
        const idle = now() - lastChangeAt >= idleAfterMs
        options.onStatus(idle ? 'idle' : 'live')
        backoff = pollIntervalMs
        schedule(idle ? idleIntervalMs : pollIntervalMs)
        return
      }

      const data = await options.source.readUpdate(version)
      if (stopped) return
      const update = await options.client.poll(data)
      if (stopped) return

      lastFingerprint = version.fingerprint
      lastChangeAt = now()
      backoff = pollIntervalMs
      if (update) options.onUpdate(update)
      options.onStatus('live')
      schedule(pollIntervalMs)
    } catch (cause) {
      if (stopped) return
      const error = LiveSourceError.from(cause)
      if (error.kind === 'source-rewritten' || error.kind === 'source-unavailable') {
        options.onStatus('error', error.message)
        stop()
        options.onStopped?.(error)
        return
      }
      options.onStatus('error', error.message)
      backoff = Math.min(maxBackoffMs, Math.max(pollIntervalMs, backoff * 2))
      schedule(backoff)
    }
  }

  const start = (): void => {
    if (!stopped) return
    stopped = false
    hidden = false
    lastFingerprint = null
    lastChangeAt = now()
    backoff = pollIntervalMs
    options.onStatus('connecting')

    if (options.visibility) {
      hidden = !options.visibility.isVisible()
      unsubscribe = options.visibility.subscribe((visible) => {
        const shouldResume = hidden && visible
        hidden = !visible
        if (shouldResume && !stopped) schedule(0)
      })
    }

    schedule(0)
  }

  return {
    start,
    stop,
    dispose() {
      stop()
      options.source.close()
    },
    pollOnce,
  }
}