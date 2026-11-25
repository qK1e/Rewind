import { describe, expect, it } from 'vitest'
import { createDemoSession } from '../../core/demo/demoSession'
import { buildReplay, type ReplayStep } from '../../core/engine/replay'
import type { SessionEvent } from '../../core/model'
import {
  buildFocusTimeline,
  changeIndices,
  focusStartOf,
  MIN_FOCUS_SEGMENT_MS,
  nearestFocusIndex,
  timeAt,
} from '../editsFocus'

function message(id: string): SessionEvent {
  return { kind: 'assistant_message', id, ts: 0, text: id }
}

function step(
  id: string,
  startMs: number,
  durationMs: number,
  options: { edit?: boolean } = {},
): ReplayStep {
  const event = message(id)
  return {
    event,
    startMs,
    durationMs,
    revealMs: durationMs,
    fs: options.edit
      ? { path: `src/${id}.ts`, kind: 'modify', before: 'a', after: 'b', conflict: false }
      : null,
    fsDelta: null,
    seed: null,
    conflict: false,
  }
}

describe('changeIndices', () => {
  it('keeps reconstruction, fs deltas and patch-only steps', () => {
    const steps: ReplayStep[] = [
      { ...step('message', 0, 10), event: { kind: 'user_message', id: 'u', ts: 0, text: 'hi' } },
      { ...step('reasoning', 10, 10), event: { kind: 'reasoning', id: 'r', ts: 0, text: 'think' } },
      step('write', 20, 10, { edit: true }),
      {
        ...step('patch', 30, 10),
        event: {
          kind: 'tool',
          id: 'patch',
          ts: 0,
          callId: 'patch',
          tool: { name: 'bash', command: 'x' },
          status: 'completed',
          patchChanges: [{ path: 'src/a.ts', diff: '@@ -1 +1 @@' }],
        },
      },
      {
        ...step('delta', 40, 10),
        fsDelta: {
          eventId: 'delta',
          files: [{ path: 'src/b.ts', kind: 'modify', before: 'a', after: 'b' }],
        },
      },
      { ...step('read', 50, 10), seed: { path: 'src/c.ts', content: 'x' } },
      {
        ...step('bash', 60, 10),
        event: {
          kind: 'tool',
          id: 'bash',
          ts: 0,
          callId: 'bash',
          tool: { name: 'bash', command: 'echo' },
          status: 'completed',
        },
      },
    ]

    expect(changeIndices(steps)).toEqual([2, 3, 4])
  })
})

describe('buildFocusTimeline', () => {
  const steps = [
    step('plain', 100, 50),
    step('first', 150, 200, { edit: true }),
    step('zero', 350, 0, { edit: true }),
    step('last', 350, 75, { edit: true }),
  ]
  const timeline = buildFocusTimeline(steps, [1, 2, 3])

  it('keeps every step duration and removes gaps between edits', () => {
    expect(timeline.totalMs).toBe(276)
    expect(timeline.segments).toEqual([
      { realIndex: 1, realStart: 150, realEnd: 350, focusStart: 0, focusEnd: 200 },
      { realIndex: 2, realStart: 350, realEnd: 350, focusStart: 200, focusEnd: 201 },
      { realIndex: 3, realStart: 350, realEnd: 425, focusStart: 201, focusEnd: 276 },
    ])
  })

  it('gives a zero-length step a reachable segment', () => {
    const segment = timeline.segments[1]
    expect(segment.focusEnd - segment.focusStart).toBe(MIN_FOCUS_SEGMENT_MS)
  })

  it('maps focus time to the real step at the start, middle and boundary', () => {
    const start = timeAt(timeline, 0)
    expect(start?.realIndex).toBe(1)
    expect(start?.fraction).toBe(0)
    expect(start?.realTime).toBe(150)

    const middle = timeAt(timeline, 100)
    expect(middle?.realIndex).toBe(1)
    expect(middle?.fraction).toBe(0.5)
    expect(middle?.realTime).toBe(250)

    const boundary = timeAt(timeline, 200)
    expect(boundary?.realIndex).toBe(2)
    expect(boundary?.segmentIndex).toBe(1)
    expect(boundary?.fraction).toBe(0)
    expect(boundary?.realTime).toBe(350)

    const middleOfLast = timeAt(timeline, 238.5)
    expect(middleOfLast?.realIndex).toBe(3)
    expect(middleOfLast?.fraction).toBe(0.5)
    expect(middleOfLast?.realTime).toBe(387.5)
  })

  it('clamps focus time to the timeline', () => {
    expect(timeAt(timeline, -50)?.realIndex).toBe(1)
    expect(timeAt(timeline, 10_000)?.realIndex).toBe(3)
    expect(timeAt(timeline, 10_000)?.fraction).toBe(1)
  })

  it('returns null for an empty timeline', () => {
    expect(timeAt({ segments: [], totalMs: 0 }, 0)).toBeNull()
  })

  it('finds the segment start for a real step', () => {
    expect(focusStartOf(timeline, 1)).toBe(0)
    expect(focusStartOf(timeline, 2)).toBe(200)
    expect(focusStartOf(timeline, 0)).toBeNull()
  })

  it('finds the nearest edit before and after a real step', () => {
    expect(nearestFocusIndex(timeline, 0, 1)).toBe(1)
    expect(nearestFocusIndex(timeline, 0, -1)).toBeNull()
    expect(nearestFocusIndex(timeline, 2, -1)).toBe(1)
    expect(nearestFocusIndex(timeline, 2, 1)).toBe(3)
    expect(nearestFocusIndex(timeline, 4, -1)).toBe(3)
    expect(nearestFocusIndex(timeline, 4, 1)).toBeNull()
  })
})

describe('demo session', () => {
  it('selects only file-changing steps and keeps the focus timeline contiguous', () => {
    const replay = buildReplay(createDemoSession())
    const indices = changeIndices(replay.steps)
    const timeline = buildFocusTimeline(replay.steps, indices)

    expect(indices).toHaveLength(6)
    expect(timeline.segments.map((segment) => segment.realIndex)).toEqual(indices)
    expect(timeline.segments[0].focusStart).toBe(0)
    expect(timeline.totalMs).toBe(
      indices.reduce(
        (sum, index) => sum + Math.max(MIN_FOCUS_SEGMENT_MS, replay.steps[index].durationMs),
        0,
      ),
    )
    timeline.segments.forEach((segment, position) => {
      if (position === 0) return
      expect(segment.focusStart).toBe(timeline.segments[position - 1].focusEnd)
    })
  })
})
