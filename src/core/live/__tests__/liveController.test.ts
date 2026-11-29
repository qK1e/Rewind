import { describe, expect, it, vi } from 'vitest'
import { createLivePoller, type LivePollerOptions } from '../liveController'
import { LiveSourceError, type LivePollData, type LiveSessionSource, type LiveVersion } from '../types'
import type { PrepareRequest } from '../../pipeline/protocol'

function textVersion(size: number): LiveVersion {
  return { kind: 'text', fingerprint: String(size), file: { size, mtimeMs: 1 } }
}

function makeSource() {
  const state = {
    probes: 0,
    reads: 0,
    version: textVersion(1),
    closed: false,
    fail: null as Error | null,
  }
  const source: LiveSessionSource = {
    source: 'claude',
    async probe() {
      state.probes += 1
      if (state.fail) throw state.fail
      return state.version
    },
    async initialRequest(): Promise<PrepareRequest> {
      return { kind: 'text', source: 'claude', fileName: 'x', text: '' }
    },
    async readUpdate(): Promise<LivePollData> {
      state.reads += 1
      return { kind: 'text', source: 'claude', full: false, files: [] }
    },
    close() {
      state.closed = true
    },
  }
  return { source, state }
}

function setup(overrides: Partial<LivePollerOptions> = {}) {
  const { source, state } = makeSource()
  const updates: unknown[] = []
  const statuses: Array<{ status: string; message?: string | null }> = []
  const delays: number[] = []
  const cancelled: unknown[] = []
  const tasks: Array<() => void> = []
  const stopped = vi.fn()

  const poller = createLivePoller({
    source,
    client: { poll: async () => null },
    onUpdate: (update) => updates.push(update),
    onStatus: (status, message) => statuses.push({ status, message }),
    onStopped: stopped,
    now: () => overrides.now?.() ?? 0,
    schedule: (task, delay) => {
      delays.push(delay)
      tasks.push(task)
      return tasks.length
    },
    cancel: (handle) => cancelled.push(handle),
    pollIntervalMs: 1000,
    idleIntervalMs: 5000,
    idleAfterMs: 60_000,
    maxBackoffMs: 10_000,
    ...overrides,
  })

  return { poller, state, updates, statuses, delays, cancelled, stopped, tasks }
}

describe('live poller', () => {
  it('reads changed data and reports live status', async () => {
    const { poller, state, statuses, delays } = setup()
    poller.start()
    await poller.pollOnce()

    expect(state.probes).toBe(1)
    expect(state.reads).toBe(1)
    expect(statuses.map((entry) => entry.status)).toEqual(['connecting', 'live'])
    expect(delays).toEqual([0, 1000])
    poller.stop()
  })

  it('does not read unchanged data and switches to idle after the threshold', async () => {
    let now = 0
    const { poller, state, statuses, delays } = setup({ now: () => now })
    poller.start()
    await poller.pollOnce()
    expect(state.reads).toBe(1)

    now = 61_000
    await poller.pollOnce()
    expect(state.reads).toBe(1)
    expect(statuses.at(-1)?.status).toBe('idle')
    expect(delays.at(-1)).toBe(5000)
    poller.stop()
  })

  it('pauses polls while the window is hidden and resumes when visible', async () => {
    let visible = false
    const holder: { listener: ((value: boolean) => void) | null } = { listener: null }
    const { poller, state, delays } = setup({
      visibility: {
        isVisible: () => visible,
        subscribe: (next) => {
          holder.listener = next
          return () => {
            holder.listener = null
          }
        },
      },
    })

    poller.start()
    await poller.pollOnce()
    expect(state.probes).toBe(0)

    visible = true
    holder.listener?.(true)
    expect(delays.at(-1)).toBe(0)
    poller.stop()
  })

  it('backs off exponentially on temporary errors', async () => {
    const { poller, state, statuses, delays } = setup()
    state.fail = new LiveSourceError('read-failed', 'read-failed: boom')
    poller.start()
    await poller.pollOnce()
    expect(statuses.at(-1)).toEqual({ status: 'error', message: 'read-failed: boom' })
    expect(delays.at(-1)).toBe(2000)

    await poller.pollOnce()
    expect(delays.at(-1)).toBe(4000)

    state.fail = null
    await poller.pollOnce()
    expect(statuses.at(-1)?.status).toBe('live')
    poller.stop()
  })

  it('stops on a rewritten source and keeps the error visible', async () => {
    const { poller, state, statuses, stopped } = setup()
    state.fail = new LiveSourceError('source-rewritten', 'source-rewritten: shrank')
    poller.start()
    await poller.pollOnce()

    expect(statuses.at(-1)).toEqual({
      status: 'error',
      message: 'source-rewritten: shrank',
    })
    expect(stopped).toHaveBeenCalledOnce()
    expect((stopped.mock.calls[0][0] as LiveSourceError).kind).toBe('source-rewritten')

    const probes = state.probes
    await poller.pollOnce()
    expect(state.probes).toBe(probes)
  })

  it('closes the source on dispose', () => {
    const { poller, state } = setup()
    poller.start()
    poller.dispose()
    expect(state.closed).toBe(true)
  })
})