import { describe, expect, it } from 'vitest'
import type { ReplayStep } from '../../core/engine/replay'
import type { SessionEvent, SessionMeta } from '../../core/model'
import { buildModelSegments, modelTimeline } from '../modelSegments'

function step(event: SessionEvent): ReplayStep {
  return {
    event,
    startMs: event.ts,
    durationMs: 10,
    revealMs: 10,
    fs: null,
    fsDelta: null,
    seed: null,
    conflict: false,
  }
}

function baseSession(overrides: Partial<SessionMeta> = {}): SessionMeta {
  return {
    id: 'session-1',
    source: 'opencode',
    title: 'Session',
    ...overrides,
  }
}

describe('modelTimeline', () => {
  it('places the initial model first and the switches in order', () => {
    const timeline = modelTimeline(
      baseSession({
        model: { id: 'a' },
        models: [{ id: 'a' }, { id: 'b' }],
        modelSwitches: [
          { ts: 300, model: { id: 'b' } },
          { ts: 500, model: { id: 'a' } },
        ],
      }),
    )

    expect(timeline.map((entry) => entry.model.id)).toEqual(['a', 'b', 'a'])
    expect(timeline[0].ts).toBe(Number.NEGATIVE_INFINITY)
    expect(timeline[1]).toEqual({ ts: 300, model: { id: 'b' } })
  })

  it('keeps a single model without switches', () => {
    const timeline = modelTimeline(baseSession({ model: { id: 'x', provider: 'p' } }))
    expect(timeline).toEqual([{ ts: Number.NEGATIVE_INFINITY, model: { id: 'x', provider: 'p' } }])
  })

  it('is empty when the source reports no model', () => {
    expect(modelTimeline(baseSession())).toEqual([])
  })
})

describe('buildModelSegments', () => {
  it('splits steps by switch time and sums per-step usage', () => {
    const session = baseSession({
      model: { id: 'a' },
      models: [{ id: 'a' }, { id: 'b' }],
      modelSwitches: [
        { ts: 300, model: { id: 'b' } },
        { ts: 500, model: { id: 'a' } },
      ],
    })
    const steps = [
      step({ kind: 'user_message', id: 'e1', ts: 100, text: 'x' }),
      step({
        kind: 'assistant_message',
        id: 'e2',
        ts: 200,
        text: 'y',
        usage: { inputTokens: 10, outputTokens: 2, cost: 0.1 },
      }),
      step({
        kind: 'tool',
        id: 'e3',
        ts: 400,
        callId: 'c',
        status: 'completed',
        tool: { name: 'read_file', path: 'a' },
        usage: { inputTokens: 5 },
      }),
      step({
        kind: 'assistant_message',
        id: 'e4',
        ts: 600,
        text: 'z',
        usage: { outputTokens: 3 },
      }),
    ]

    const segments = buildModelSegments(session, steps)

    expect(segments).toHaveLength(3)
    expect(segments[0]).toMatchObject({
      model: { id: 'a' },
      firstStepIndex: 0,
      stepCount: 2,
      toolCount: 0,
      durationMs: 100,
      usage: { inputTokens: 10, outputTokens: 2, cost: 0.1 },
    })
    expect(segments[1]).toMatchObject({
      model: { id: 'b' },
      firstStepIndex: 2,
      stepCount: 1,
      toolCount: 1,
      durationMs: 0,
      usage: { inputTokens: 5 },
    })
    expect(segments[2]).toMatchObject({
      model: { id: 'a' },
      firstStepIndex: 3,
      stepCount: 1,
      toolCount: 0,
      durationMs: 0,
      usage: { outputTokens: 3 },
    })
  })

  it('keeps one segment with all steps for a single-model session', () => {
    const session = baseSession({ source: 'codex', model: { id: 'x', provider: 'p' } })
    const steps = [
      step({ kind: 'user_message', id: 'e1', ts: 100, text: 'x' }),
      step({
        kind: 'tool',
        id: 'e2',
        ts: 200,
        callId: 'c',
        status: 'completed',
        tool: { name: 'bash', command: 'ls' },
      }),
    ]

    const segments = buildModelSegments(session, steps)
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({
      model: { id: 'x', provider: 'p' },
      firstStepIndex: 0,
      stepCount: 2,
      toolCount: 1,
      durationMs: 100,
    })
    expect(segments[0].usage).toBeUndefined()
  })

  it('is empty when the source reports no model', () => {
    expect(buildModelSegments(baseSession(), [])).toEqual([])
  })
})
