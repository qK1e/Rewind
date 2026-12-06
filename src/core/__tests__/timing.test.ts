import { describe, expect, it } from 'vitest'
import {
  buildSchedule,
  DEFAULT_TIMING,
  estimateDuration,
  isConsoleEvent,
  type TimingOptions,
} from '../engine/timing'
import type { SessionEvent } from '../model'

function bashEvent(output: string, id = 'bash'): SessionEvent {
  return {
    kind: 'tool',
    id,
    ts: 0,
    callId: `call-${id}`,
    tool: { name: 'bash', command: 'npm test' },
    status: 'completed',
    output,
  }
}

function writeEvent(content: string): SessionEvent {
  return {
    kind: 'tool',
    id: 'write',
    ts: 0,
    callId: 'call-write',
    tool: { name: 'write_file', path: 'src/a.ts', content },
    status: 'completed',
  }
}

function messageEvent(text: string): SessionEvent {
  return { kind: 'assistant_message', id: 'message', ts: 0, text }
}

describe('isConsoleEvent', () => {
  it('detects only bash tool calls', () => {
    expect(isConsoleEvent(bashEvent('ok'))).toBe(true)
    expect(isConsoleEvent(writeEvent('code'))).toBe(false)
    expect(isConsoleEvent({ kind: 'assistant_message', id: 'm', ts: 0, text: 'hi' })).toBe(false)
  })
})

describe('buildSchedule console timing', () => {
  it('keeps a long console output within the fixed step budget', () => {
    const [step] = buildSchedule([bashEvent('x'.repeat(100_000))])

    expect(step.durationMs).toBeLessThanOrEqual(400)
    expect(step.revealMs).toBeLessThanOrEqual(150)
    expect(step.revealMs).toBeLessThanOrEqual(step.durationMs)
  })

  it('uses the same budget for a short command', () => {
    const [longStep] = buildSchedule([bashEvent('x'.repeat(100_000))])
    const [shortStep] = buildSchedule([bashEvent('ok')])

    expect(shortStep.durationMs).toBe(longStep.durationMs)
    expect(shortStep.revealMs).toBe(longStep.revealMs)
  })

  it('keeps the cinematic duration for non-write steps', () => {
    const content = 'x'.repeat(4000)
    const [step] = buildSchedule([messageEvent(content)])

    expect(step.durationMs).toBe(estimateDuration(content, DEFAULT_TIMING))
    expect(step.durationMs).toBeGreaterThan(400)
    expect(step.revealMs).toBe(step.durationMs)
  })

  it('caps the duration of a large write step', () => {
    const content = 'x'.repeat(500_000)
    const [step] = buildSchedule([writeEvent(content)])

    expect(step.durationMs).toBe(DEFAULT_TIMING.writeStepMaxMs)
    expect(step.revealMs).toBe(step.durationMs)
  })

  it('keeps write duration proportional to the content below the cap', () => {
    const [shortStep] = buildSchedule([writeEvent('x'.repeat(50))])
    const [longStep] = buildSchedule([writeEvent('x'.repeat(100))])

    expect(shortStep.durationMs).toBe(estimateDuration('x'.repeat(50), DEFAULT_TIMING))
    expect(longStep.durationMs).toBe(estimateDuration('x'.repeat(100), DEFAULT_TIMING))
    expect(longStep.durationMs).toBeGreaterThan(shortStep.durationMs)
    expect(shortStep.durationMs).toBeLessThanOrEqual(DEFAULT_TIMING.writeStepMaxMs)
  })

  it('caps a write step in real mode as well', () => {
    const events: SessionEvent[] = [
      writeEvent('x'.repeat(500_000)),
      { ...messageEvent('next'), ts: 60_000 },
    ]
    const [step] = buildSchedule(events, { ...DEFAULT_TIMING, mode: 'real' })

    expect(step.durationMs).toBe(DEFAULT_TIMING.writeStepMaxMs)
  })

  it('caps the reveal window in real mode without shortening the real gap', () => {
    const options: TimingOptions = { ...DEFAULT_TIMING, mode: 'real' }
    const events: SessionEvent[] = [
      bashEvent('x'.repeat(100_000), 'first'),
      { ...bashEvent('ok', 'second'), ts: 3000 },
    ]
    const [step] = buildSchedule(events, options)

    expect(step.durationMs).toBe(3000)
    expect(step.revealMs).toBe(DEFAULT_TIMING.consoleRevealMs)
    expect(step.revealMs).toBeLessThan(step.durationMs)
  })

  it('never reveals content for longer than its step', () => {
    const options: TimingOptions = { ...DEFAULT_TIMING, consoleStepMs: 50 }
    const schedule = buildSchedule(
      [bashEvent('x'.repeat(1000)), writeEvent('code')],
      options,
    )

    for (const step of schedule) {
      expect(step.revealMs).toBeLessThanOrEqual(step.durationMs)
    }
  })
})
