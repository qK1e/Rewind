import { describe, expect, it } from 'vitest'
import type {
  OpencodeRawSession,
  OpencodeSnapshotPlan,
} from '../../adapters/opencode'
import type { SnapshotDeltaBatch, LiveTransport } from '../transport'
import { OpencodeLiveSource } from '../opencodeSource'
import type { OpencodeSessionDelta, OpencodeVersion } from '../types'

function baseRaw(): OpencodeRawSession {
  return {
    schema: 'v2',
    session: {
      id: 's1',
      project_id: 'p1',
      title: 'Live',
      directory: 'C:/work',
      time_created: 1,
      time_updated: 10,
    },
    messages: [
      { id: 'u1', type: 'user', time_created: 2, data: { text: 'hello', time: { created: 2 } } },
      {
        id: 'a1',
        type: 'assistant',
        time_created: 3,
        data: { snapshot: { start: 'tree-a', end: 'tree-b', files: ['src/a.ts'] } },
      },
    ],
    parts: [{ id: 'p0', message_id: 'a1', time_created: 3, data: { type: 'text', text: 'answer' } }],
  }
}

function version(overrides: Partial<OpencodeVersion> = {}): OpencodeVersion {
  return {
    schema: 'v2',
    timeUpdated: 10,
    messageCount: 2,
    partCount: 1,
    totalLength: 100,
    maxUpdated: 10,
    ...overrides,
  }
}

class FakeOpencodeTransport implements LiveTransport {
  current = version()
  sinceResult: OpencodeSessionDelta | null = null
  sinceCalls: OpencodeVersion[] = []
  plans: OpencodeSnapshotPlan[] = []
  batch: SnapshotDeltaBatch = { steps: [] }

  async probeFile(): Promise<never> {
    throw new Error('not supported')
  }

  async readTail(): Promise<never> {
    throw new Error('not supported')
  }

  async opencodeVersion(): Promise<OpencodeVersion> {
    return this.current
  }

  async opencodeSince(_sessionId: string, since: OpencodeVersion): Promise<OpencodeSessionDelta> {
    this.sinceCalls.push(since)
    if (!this.sinceResult) throw new Error('no since result')
    return this.sinceResult
  }

  async loadOpencode(): Promise<OpencodeRawSession> {
    return baseRaw()
  }

  async snapshotDeltas(plan: OpencodeSnapshotPlan): Promise<SnapshotDeltaBatch> {
    this.plans.push(plan)
    return this.batch
  }
}

describe('OpencodeLiveSource', () => {
  it('builds the initial request and requests deltas for snapshot steps', async () => {
    const transport = new FakeOpencodeTransport()
    transport.batch = {
      steps: [
        {
          eventId: 'p0',
          files: [
            { path: 'C:/work/src/a.ts', kind: 'modify', before: 'one', after: 'two', binary: false },
          ],
        },
      ],
    }
    const source = new OpencodeLiveSource('s1', transport)

    const request = await source.initialRequest()
    expect(request.kind).toBe('opencode')
    if (request.kind === 'opencode') {
      expect(request.raw.session.id).toBe('s1')
      expect(request.deltas).toHaveLength(1)
      expect(request.deltas[0].eventId).toBe('p0')
    }
    expect(transport.plans[0].steps[0].eventId).toBe('p0')
  })

  it('merges incremental rows and requests deltas only for changed steps', async () => {
    const transport = new FakeOpencodeTransport()
    const source = new OpencodeLiveSource('s1', transport)
    await source.initialRequest()

    transport.current = version({ timeUpdated: 20, messageCount: 3, partCount: 2, maxUpdated: 20 })
    transport.sinceResult = {
      schema: 'v2',
      full: false,
      session: { ...baseRaw().session, time_updated: 20 },
      messages: [
        {
          id: 'a2',
          type: 'assistant',
          time_created: 8,
          data: { snapshot: { start: 'tree-b', end: 'tree-c', files: ['src/b.ts'] } },
        },
      ],
      parts: [{ id: 'p2', message_id: 'a2', time_created: 8, data: { type: 'text', text: 'next' } }],
    }
    transport.batch = {
      steps: [
        {
          eventId: 'p2',
          files: [
            { path: 'C:/work/src/b.ts', kind: 'create', before: null, after: 'b', binary: false },
          ],
        },
      ],
    }

    const update = await source.readUpdate(await source.probe())
    expect(update.kind).toBe('opencode')
    if (update.kind === 'opencode') {
      expect(update.full).toBe(false)
      expect(update.delta.messages[0].id).toBe('a2')
      expect(update.deltas.map((delta) => delta.eventId)).toEqual(['p2'])
    }
    expect(transport.sinceCalls[0]?.maxUpdated).toBe(10)
    expect(transport.plans.at(-1)?.steps.map((step) => step.eventId)).toEqual(['p2'])

    // Повторный опрос без изменений не должен заново запрашивать дельты.
    const planCount = transport.plans.length
    transport.current = version({ timeUpdated: 21, messageCount: 4, partCount: 3, maxUpdated: 21 })
    transport.sinceResult = {
      schema: 'v2',
      full: false,
      session: { ...baseRaw().session, time_updated: 21 },
      messages: [],
      parts: [],
    }
    await source.readUpdate(await source.probe())
    expect(transport.plans.length).toBe(planCount)
    expect(transport.sinceCalls.at(-1)?.maxUpdated).toBe(20)
  })

  it('replaces accumulated rows on full re-read (v1 and deletions)', async () => {
    const transport = new FakeOpencodeTransport()
    const source = new OpencodeLiveSource('s1', transport)
    await source.initialRequest()

    transport.current = version({ schema: 'v1', messageCount: 1, partCount: 0, maxUpdated: 1 })
    transport.sinceResult = {
      schema: 'v1',
      full: true,
      session: baseRaw().session,
      messages: [
        { id: 'u1', time_created: 2, data: { role: 'user', text: 'only' } },
      ],
      parts: [
        { id: 'u1-part', message_id: 'u1', time_created: 2, data: { type: 'text', text: 'only' } },
      ],
    }

    const update = await source.readUpdate(await source.probe())
    expect(update.kind).toBe('opencode')
    if (update.kind === 'opencode') {
      expect(update.full).toBe(true)
      expect(update.delta.schema).toBe('v1')
    }
  })
})