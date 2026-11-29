import type { LiveRequestMessage, LiveResponse } from './liveProtocol'
import { createLiveHandler } from './session-live.handler'

interface WorkerScope {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<LiveRequestMessage>) => void,
  ) => void
  postMessage: (message: LiveResponse) => void
}

const scope = self as unknown as WorkerScope
const handler = createLiveHandler()

scope.addEventListener('message', (event) => {
  const message = event.data
  try {
    if (message.type === 'init') {
      const result = handler.init(message.request)
      scope.postMessage({
        type: 'init',
        requestId: message.requestId,
        ok: true,
        result,
      })
      return
    }

    const update = handler.poll(message.data)
    scope.postMessage({
      type: 'poll',
      requestId: message.requestId,
      ok: true,
      update,
    })
  } catch (cause) {
    scope.postMessage({
      type: message.type,
      requestId: message.requestId,
      ok: false,
      error: cause instanceof Error ? cause.message : String(cause),
    })
  }
})