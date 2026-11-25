import { prepareSession } from './prepareSession'
import type { PrepareRequest, PrepareResponse } from './protocol'

interface PrepareMessage {
  requestId: number
  request: PrepareRequest
}

interface WorkerScope {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<PrepareMessage>) => void,
  ) => void
  postMessage: (message: PrepareResponse) => void
}

const scope = self as unknown as WorkerScope

scope.addEventListener('message', (event) => {
  const { requestId, request } = event.data
  try {
    scope.postMessage({ requestId, ok: true, result: prepareSession(request) })
  } catch (cause) {
    scope.postMessage({
      requestId,
      ok: false,
      error: cause instanceof Error ? cause.message : String(cause),
    })
  }
})
