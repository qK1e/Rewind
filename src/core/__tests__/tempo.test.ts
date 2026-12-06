import { describe, expect, it } from 'vitest'
import { createDemoSession } from '../demo/demoSession'
import {
  activeStepIndex,
  buildReplay,
  retimePosition,
  retimeReplay,
  stepFraction,
} from '../engine/replay'
import {
  DEFAULT_TIMING,
  hasUsableTimestamps,
  MIN_REAL_GAP_MS,
  MIN_REAL_SPAN_MS,
} from '../engine/timing'
import type { Session, SessionEvent } from '../model'

function sessionWith(events: SessionEvent[]): Session {
  return {
    version: 1,
    id: 'tempo-test',
    source: 'generic',
    title: 'tempo-test',
    events,
  }
}

function message(id: string, ts: number): SessionEvent {
  return { kind: 'assistant_message', id, ts, text: id }
}

describe('hasUsableTimestamps', () => {
  it('accepts a session with real elapsed time', () => {
    expect(hasUsableTimestamps(createDemoSession())).toBe(true)
  })

  it('rejects synthetic timestamps that look like indexes', () => {
    const session = sessionWith([message('a', 0), message('b', 1), message('c', 2)])

    expect(hasUsableTimestamps(session)).toBe(false)
  })

  it('rejects a session with a single event', () => {
    expect(hasUsableTimestamps(sessionWith([message('a', 10_000)]))).toBe(false)
  })

  it('rejects non-finite and decreasing timestamps', () => {
    const broken = sessionWith([message('a', 0), message('b', 5000), message('c', 1000)])
    const notFinite = sessionWith([message('a', Number.NaN), message('b', 5000)])

    expect(hasUsableTimestamps(broken)).toBe(false)
    expect(hasUsableTimestamps(notFinite)).toBe(false)
  })

  it('requires both a noticeable gap and a total span', () => {
    const shortSpan = sessionWith([message('a', 0), message('b', MIN_REAL_GAP_MS)])
    const longSpanWithoutGap = sessionWith([
      message('a', 0),
      message('b', 200),
      message('c', 400),
      message('d', 600),
      message('e', 800),
      message('f', MIN_REAL_SPAN_MS),
    ])

    expect(MIN_REAL_SPAN_MS).toBeGreaterThan(MIN_REAL_GAP_MS)
    expect(hasUsableTimestamps(shortSpan)).toBe(false)
    expect(hasUsableTimestamps(longSpanWithoutGap)).toBe(false)
  })
})

describe('retimeReplay', () => {
  it('recomputes step times in real mode and keeps file metadata', () => {
    const cinematic = buildReplay(createDemoSession())
    const real = retimeReplay(cinematic, { ...DEFAULT_TIMING, mode: 'real' })

    expect(real.steps).toHaveLength(cinematic.steps.length)
    expect(real.steps[0].startMs).toBe(0)
    expect(real.totalMs).toBeGreaterThan(cinematic.totalMs)
    real.steps.forEach((step, index) => {
      expect(step.event).toBe(cinematic.steps[index].event)
      expect(step.fs).toBe(cinematic.steps[index].fs)
      expect(step.fsDelta).toBe(cinematic.steps[index].fsDelta)
    })
    const last = real.steps[real.steps.length - 1]
    expect(real.totalMs).toBe(last.startMs + last.durationMs)
  })

  it('returns to the cinematic schedule', () => {
    const cinematic = buildReplay(createDemoSession())
    const real = retimeReplay(cinematic, { ...DEFAULT_TIMING, mode: 'real' })
    const restored = retimeReplay(real, DEFAULT_TIMING)

    expect(restored.totalMs).toBe(cinematic.totalMs)
    expect(restored.steps.map((step) => step.durationMs)).toEqual(
      cinematic.steps.map((step) => step.durationMs),
    )
  })
})

describe('retimePosition', () => {
  it('keeps the active step and its fraction', () => {
    const cinematic = buildReplay(createDemoSession())
    const real = retimeReplay(cinematic, { ...DEFAULT_TIMING, mode: 'real' })
    const index = 2
    const source = cinematic.steps[index]
    const timeMs = source.startMs + source.durationMs * 0.4

    const mapped = retimePosition(cinematic, real, timeMs)
    const target = real.steps[index]

    expect(activeStepIndex(real.steps, mapped)).toBe(index)
    expect(stepFraction(target, mapped)).toBeCloseTo(0.4, 5)
  })

  it('maps the end of the timeline to the new end', () => {
    const cinematic = buildReplay(createDemoSession())
    const real = retimeReplay(cinematic, { ...DEFAULT_TIMING, mode: 'real' })

    expect(retimePosition(cinematic, real, cinematic.totalMs)).toBe(real.totalMs)
  })
})
