import { prepareSession } from './prepareSession'
import type { PrepareRequest, PreparedSession, PrepareResponse } from './protocol'

interface ActiveRequest {
  worker: Worker
  cancel: (reason: Error) => void
}

let active: ActiveRequest | null = null
let nextRequestId = 1

function abortError(): Error {
  const error = new Error('Session preparation was aborted')
  error.name = 'AbortError'
  return error
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function createWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./session-pipeline.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch {
    return null
  }
}

async function prepareInMainThread(
  request: PrepareRequest,
  signal?: AbortSignal,
): Promise<PreparedSession> {
  // Даём интерфейсу отрисовать состояние загрузки до синхронной подготовки.
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  if (signal?.aborted) throw abortError()
  return prepareSession(request)
}

function terminateActive(): void {
  const current = active
  active = null
  if (!current) return
  current.cancel(abortError())
  current.worker.terminate()
}

function prepareInWorker(
  request: PrepareRequest,
  signal: AbortSignal | undefined,
  worker: Worker,
): Promise<PreparedSession> {
  const requestId = nextRequestId++

  return new Promise<PreparedSession>((resolve, reject) => {
    let settled = false

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      if (active?.worker === worker) active = null
      signal?.removeEventListener('abort', onAbort)
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onError)
      action()
    }

    const onMessage = (event: MessageEvent<PrepareResponse>) => {
      const response = event.data
      if (!response || response.requestId !== requestId) return
      finish(() => {
        if (response.ok) resolve(response.result)
        else reject(new Error(response.error))
      })
    }

    const onError = (event: ErrorEvent) => {
      finish(() => reject(new Error(event.message || 'Session pipeline worker failed')))
    }

    const onAbort = () => {
      finish(() => reject(abortError()))
      worker.terminate()
    }

    active = {
      worker,
      cancel: (reason) => finish(() => reject(reason)),
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onError)
    worker.postMessage({ requestId, request })
  })
}

/**
 * Готовит сессию в отдельном module worker. При новой подготовке текущий
 * worker завершается, поэтому устаревший результат не может быть применён.
 * Если worker недоступен, используется тот же `prepareSession` в главном потоке.
 */
export function prepare(
  request: PrepareRequest,
  signal?: AbortSignal,
): Promise<PreparedSession> {
  if (signal?.aborted) return Promise.reject(abortError())

  terminateActive()

  const worker = createWorker()
  if (!worker) return prepareInMainThread(request, signal)

  return prepareInWorker(request, signal, worker)
}
