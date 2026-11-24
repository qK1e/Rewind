import { eventText, type SessionEvent } from '../model'

export type TimingMode = 'cinematic' | 'real'

export interface TimingOptions {
  mode: TimingMode
  charsPerSecond: number
  minStepMs: number
  maxStepMs: number
  maxGapMs: number
}

export const DEFAULT_TIMING: TimingOptions = {
  mode: 'cinematic',
  charsPerSecond: 80,
  minStepMs: 180,
  maxStepMs: 5000,
  maxGapMs: 4000,
}

export interface ScheduledStep {
  event: SessionEvent
  startMs: number
  durationMs: number
}

export function estimateDuration(text: string, options: TimingOptions): number {
  const raw = (text.length / Math.max(1, options.charsPerSecond)) * 1000
  return Math.round(Math.min(options.maxStepMs, Math.max(options.minStepMs, raw)))
}

export function buildSchedule(
  events: SessionEvent[],
  options: TimingOptions = DEFAULT_TIMING,
): ScheduledStep[] {
  const schedule: ScheduledStep[] = []
  let cursor = 0

  events.forEach((event, index) => {
    let duration: number
    if (options.mode === 'real') {
      const next = events[index + 1]
      duration = next
        ? Math.min(options.maxGapMs, Math.max(options.minStepMs, next.ts - event.ts))
        : estimateDuration(eventText(event), options)
    } else {
      duration = estimateDuration(eventText(event), options)
    }

    schedule.push({ event, startMs: cursor, durationMs: duration })
    cursor += duration
  })

  return schedule
}
