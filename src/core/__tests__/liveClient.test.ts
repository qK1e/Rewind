import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LiveUpdate } from '../live/types'
import { createLiveClient } from '../pipeline/liveClient'
import type { LiveRequestMessage, LiveResponse } from '../pipeline/liveProtocol'
import type { PrepareRequest } from '../pipeline/protocol'

type Listener = (event: { data: unknown; message?: string }) => void

class FakeWorker {
  static instances: FakeWorker[] = []

  readonly listeners = new Map<string, Set<Listener>>()
  readonly requests: LiveRequestMessage[] = []
  terminated = false

  constructor() {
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

  postMessage(message: LiveRequestMessage): void {
    this.requests.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emit(response: LiveResponse): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: response })
  }
}

const globalWorker = globalThis as unknown as { Worker?: typeof Worker }

const request: PrepareRequest = {
  kind: 'text',
  source: 'claude',
  fileName: 'live.jsonl',
  text: '{"type":"user","message":{"role":"user","content":"hello"}}\n',
}

const update: LiveUpdate = {
  changedFrom: 0,
  session: {
    version: 1,
    id: 'live',
    source: 'claude',
    title: 'live',
    events: [],
  },
  steps: [],
  snapshots: [{ at: 0, files: new Map() }],
  finalFiles: new Map(),
  totalMs: 0,
  diagnostics: { changedFrom: 0, changedEvents: 0, readAt: 1 },
}

describe('live client', () => {
  beforeEach(() => {
    FakeWorker.instances = []
    globalWorker.Worker = FakeWorker as unknown as typeof Worker
  })

  afterEach(() => {
    globalWorker.Worker = undefined
    FakeWorker.instances = []
  })

  it('resolves init and serializes polls without overlapping', async () => {
    const client = createLiveClient()
    const worker = FakeWorker.instances[0]
    if (!worker) throw new Error('worker was not created')

    const init = client.init(request)
    await Promise.resolve()
    const initMessage = worker.requests[0]
    expect(initMessage.type).toBe('init')
    worker.emit({
      type: 'init',
      requestId: initMessage.requestId,
      ok: true,
      result: { sessionId: 'live', totalMs: 0, steps: 0 },
    })
    await init

    const first = client.poll({ kind: 'text', source: 'claude', full: false, files: [] })
    const second = client.poll({ kind: 'text', source: 'claude', full: false, files: [] })
    await Promise.resolve()
    expect(worker.requests).toHaveLength(2)

    const firstMessage = worker.requests[1]
    if (firstMessage.type !== 'poll') throw new Error('expected poll message')
    worker.emit({ type: 'poll', requestId: firstMessage.requestId, ok: true, update })
    await first

    await Promise.resolve()
    expect(worker.requests).toHaveLength(3)
    const secondMessage = worker.requests[2]
    if (secondMessage.type !== 'poll') throw new Error('expected poll message')
    worker.emit({ type: 'poll', requestId: secondMessage.requestId, ok: true, update: null })
    expect(await second).toBeNull()

    client.close()
    expect(worker.terminated).toBe(true)
  })

  it('rejects on worker errors and closed clients', async () => {
    const client = createLiveClient()
    const worker = FakeWorker.instances[0]
    if (!worker) throw new Error('worker was not created')

    const failing = client.poll({ kind: 'text', source: 'claude', full: false, files: [] })
    await Promise.resolve()
    const message = worker.requests[0]
    if (message.type !== 'poll') throw new Error('expected poll message')
    worker.emit({ type: 'poll', requestId: message.requestId, ok: false, error: 'parse failure' })
    await expect(failing).rejects.toThrow('parse failure')

    const pending = client.poll({ kind: 'text', source: 'claude', full: false, files: [] })
    client.close()
    await expect(pending).rejects.toThrow('closed')
  })

  it('works in the main thread when Worker is unavailable', async () => {
    globalWorker.Worker = undefined
    const client = createLiveClient()

    await client.init(request)
    expect(
      await client.poll({
        kind: 'text',
        source: 'claude',
        full: false,
        files: [{ fileName: 'live.jsonl', text: '{"type":"assistant","message":{"role":"assistant","content":"hi"}}\n' }],
      }),
    ).toMatchObject({ changedFrom: 1 })
    expect(await client.poll({ kind: 'text', source: 'claude', full: false, files: [] })).toBeNull()
    client.close()
  })
})