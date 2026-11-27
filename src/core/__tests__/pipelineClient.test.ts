import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SESSION_FORMAT_VERSION, type Session } from '../model'
import { prepare } from '../pipeline/client'
import { prepareSession } from '../pipeline/prepareSession'
import type { PrepareRequest, PrepareResponse } from '../pipeline/protocol'

type Listener = (event: { data: unknown }) => void

interface PostedMessage {
  requestId: number
  request: PrepareRequest
}

class FakeWorker {
  static instances: FakeWorker[] = []

  readonly listeners = new Map<string, Set<Listener>>()
  readonly requests: PostedMessage[] = []
  readonly url: URL
  readonly options?: unknown
  terminated = false

  constructor(url: URL, options?: unknown) {
    this.url = url
    this.options = options
    FakeWorker.instances.push(this)
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener)
  }

  postMessage(message: PostedMessage): void {
    this.requests.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emit(response: PrepareResponse): void {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data: response })
    }
  }
}

const globalWorker = globalThis as unknown as { Worker?: typeof Worker }

function session(id = 'pipeline-test'): Session {
  return {
    version: SESSION_FORMAT_VERSION,
    id,
    source: 'generic',
    title: id,
    events: [
      { kind: 'user_message', id: `${id}-1`, ts: 1, text: 'hello' },
      { kind: 'assistant_message', id: `${id}-2`, ts: 2, text: 'world' },
    ],
  }
}

function request(id = 'pipeline-test'): PrepareRequest {
  return { kind: 'session', session: session(id) }
}

describe('pipeline client', () => {
  beforeEach(() => {
    FakeWorker.instances = []
    globalWorker.Worker = FakeWorker as unknown as typeof Worker
  })

  afterEach(() => {
    globalWorker.Worker = undefined
    for (const worker of FakeWorker.instances) worker.terminate()
    FakeWorker.instances = []
  })

  it('resolves with the result from the worker', async () => {
    const next = request()
    const promise = prepare(next)
    const worker = FakeWorker.instances.at(-1)
    if (!worker) throw new Error('worker was not created')

    const posted = worker.requests[0]
    worker.emit({ requestId: posted.requestId, ok: true, result: prepareSession(next) })

    const prepared = await promise
    expect(prepared.session.id).toBe('pipeline-test')
    expect(prepared.replay.steps).toHaveLength(2)
  })

  it('ignores a response from a stale request', async () => {
    const first = prepare(request('first'))
    const firstWorker = FakeWorker.instances.at(-1)
    if (!firstWorker) throw new Error('first worker was not created')
    const firstError = first.then(
      () => null,
      (error: unknown) => error,
    )

    const second = prepare(request('second'))
    const secondWorker = FakeWorker.instances.at(-1)
    if (!secondWorker) throw new Error('second worker was not created')
    expect(firstWorker.terminated).toBe(true)

    const stale = firstWorker.requests[0]
    firstWorker.emit({ requestId: stale.requestId, ok: true, result: prepareSession(request('first')) })
    secondWorker.emit({
      requestId: stale.requestId,
      ok: true,
      result: prepareSession(request('stale')),
    })

    const posted = secondWorker.requests[0]
    secondWorker.emit({
      requestId: posted.requestId,
      ok: true,
      result: prepareSession(request('second')),
    })

    expect((await firstError as Error).name).toBe('AbortError')
    expect((await second).session.id).toBe('second')
  })

  it('rejects the promise and terminates the worker on abort', async () => {
    const controller = new AbortController()
    const promise = prepare(request(), controller.signal)
    const worker = FakeWorker.instances.at(-1)
    if (!worker) throw new Error('worker was not created')

    controller.abort()

    const error = await promise.then(
      () => null,
      (cause: unknown) => cause,
    )
    expect((error as Error).name).toBe('AbortError')
    expect(worker.terminated).toBe(true)
  })

  it('falls back to the same preparation when Worker is unavailable', async () => {
    globalWorker.Worker = undefined
    const next = request()
    const expected = prepareSession(next)

    const prepared = await prepare(next)

    expect(prepared.session.id).toBe(expected.session.id)
    expect(prepared.replay.totalMs).toBe(expected.replay.totalMs)
    expect(prepared.replay.steps.map((step) => step.event.id)).toEqual(
      expected.replay.steps.map((step) => step.event.id),
    )
    expect([...prepared.replay.finalFiles.entries()]).toEqual([
      ...expected.replay.finalFiles.entries(),
    ])
  })
})
