import type { LivePollData, LiveUpdate } from '../live/types'
import type { LiveRequestMessage, LiveResponse } from './liveProtocol'
import type { PrepareRequest } from './protocol'
import { createLiveHandler } from './session-live.handler'

const REQUEST_TIMEOUT_MS = 30_000

export interface LiveClient {
  init(request: PrepareRequest): Promise<void>
  poll(data: LivePollData): Promise<LiveUpdate | null>
  close(): void
}

interface PendingRequest {
  resolve: (response: LiveResponse) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | undefined
}

function createWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./session-live.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch {
    return null
  }
}

export function createLiveClient(): LiveClient {
  const worker = createWorker()
  let fallback = worker ? null : createLiveHandler()
  const pending = new Map<number, PendingRequest>()
  let nextRequestId = 1
  let closed = false
  let tail: Promise<unknown> = Promise.resolve()

  const failAll = (message: string): void => {
    for (const [requestId, request] of pending) {
      pending.delete(requestId)
      if (request.timer) clearTimeout(request.timer)
      request.reject(new Error(message))
    }
  }

  if (worker) {
    worker.addEventListener('message', (event: MessageEvent<LiveResponse>) => {
      const response = event.data
      if (!response) return
      const request = pending.get(response.requestId)
      if (!request) return
      pending.delete(response.requestId)
      if (request.timer) clearTimeout(request.timer)
      request.resolve(response)
    })
    worker.addEventListener('error', (event: ErrorEvent) => {
      failAll(event.message || 'live session worker failed')
    })
  }

  const send = (message: LiveRequestMessage): Promise<LiveResponse> => {
    return new Promise<LiveResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(message.requestId)
        reject(new Error('live session request timed out'))
      }, REQUEST_TIMEOUT_MS)
      pending.set(message.requestId, { resolve, reject, timer })
      worker?.postMessage(message)
    })
  }

  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const execute = (): Promise<T> =>
      closed ? Promise.reject(new Error('live client is closed')) : task()
    const result = tail.then(execute, execute)
    tail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  const toError = (response: LiveResponse): Error =>
    new Error(response.ok ? 'live update failed' : response.error)

  return {
    init(request) {
      return run(async () => {
        if (fallback) {
          fallback.init(request)
          return
        }
        const response = await send({ type: 'init', requestId: nextRequestId++, request })
        if (!response.ok) throw toError(response)
      })
    },

    poll(data) {
      return run(async () => {
        if (fallback) return fallback.poll(data)
        const response = await send({ type: 'poll', requestId: nextRequestId++, data })
        if (response.type !== 'poll' || !response.ok) throw toError(response)
        return response.update
      })
    },

    close() {
      closed = true
      failAll('live client was closed')
      worker?.terminate()
      fallback = null
    },
  }
}