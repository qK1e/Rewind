import { eventText, type Session, type SessionEvent } from '../model'

export type TimingMode = 'cinematic' | 'real'

/**
 * Порог, после которого timestamp'ы источника считаются пригодными для
 * реального темпа: сессия должна длиться хотя бы секунду и содержать заметный
 * разрыв между событиями. Синтетические источники с `ts = index` его не проходят.
 */
export const MIN_REAL_SPAN_MS = 1000
export const MIN_REAL_GAP_MS = 250

export interface TimingOptions {
  mode: TimingMode
  charsPerSecond: number
  minStepMs: number
  maxStepMs: number
  maxGapMs: number
  consoleStepMs: number
  consoleRevealMs: number
  writeStepMaxMs: number
}

export const DEFAULT_TIMING: TimingOptions = {
  mode: 'cinematic',
  charsPerSecond: 80,
  minStepMs: 180,
  maxStepMs: 5000,
  maxGapMs: 4000,
  consoleStepMs: 320,
  consoleRevealMs: 120,
  writeStepMaxMs: 2400,
}

export interface ScheduledStep {
  event: SessionEvent
  startMs: number
  durationMs: number
  revealMs: number
}

export function isConsoleEvent(event: SessionEvent): boolean {
  return event.kind === 'tool' && event.tool.name === 'bash'
}

export function isWriteEvent(event: SessionEvent): boolean {
  return event.kind === 'tool' && event.tool.name === 'write_file'
}

/**
 * Пригодны ли timestamp'ы сессии для реального темпа. Нужны минимум два
 * события с конечными неубывающими timestamp'ами, заметный разрыв и общая
 * длительность не меньше секунды: иначе `real` вырождается в минимальный шаг
 * и не отличается от синтетического темпа.
 */
export function hasUsableTimestamps(session: Session): boolean {
  const events = session.events
  if (events.length < 2) return false

  const first = events[0].ts
  if (!Number.isFinite(first)) return false

  let previous = first
  let hasGap = false
  for (const event of events.slice(1)) {
    if (!Number.isFinite(event.ts) || event.ts < previous) return false
    if (event.ts - previous >= MIN_REAL_GAP_MS) hasGap = true
    previous = event.ts
  }

  return hasGap && previous - first >= MIN_REAL_SPAN_MS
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
    const consoleEvent = isConsoleEvent(event)
    let duration: number

    if (consoleEvent && options.mode !== 'real') {
      duration = options.consoleStepMs
    } else if (options.mode === 'real') {
      const next = events[index + 1]
      duration = next
        ? Math.min(options.maxGapMs, Math.max(options.minStepMs, next.ts - event.ts))
        : estimateDuration(eventText(event), options)
    } else {
      duration = estimateDuration(eventText(event), options)
    }

    // Большой файл не должен растягивать шаг: пропорциональность объёму
    // сохраняется только до детерминированного предела.
    if (isWriteEvent(event)) duration = Math.min(duration, options.writeStepMaxMs)

    const revealMs = consoleEvent
      ? Math.min(duration, options.consoleRevealMs)
      : duration

    schedule.push({ event, startMs: cursor, durationMs: duration, revealMs })
    cursor += duration
  })

  return schedule
}
