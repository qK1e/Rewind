import { isFileChange, type ReplayStep } from '../core/engine/replay'

/** Минимальная длительность сегмента, чтобы правка оставалась достижимой. */
export const MIN_FOCUS_SEGMENT_MS = 1

export interface FocusSegment {
  /** Индекс шага в исходном `Replay`. */
  realIndex: number
  /** Начало шага на реальном таймлайне. */
  realStart: number
  /** Конец шага на реальном таймлайне. */
  realEnd: number
  /** Начало сегмента на сжатом таймлайне. */
  focusStart: number
  /** Конец сегмента на сжатом таймлайне. */
  focusEnd: number
}

export interface FocusTimeline {
  segments: FocusSegment[]
  totalMs: number
}

export interface FocusPoint {
  segment: FocusSegment
  segmentIndex: number
  realIndex: number
  /** Время внутри исходного шага. */
  realTime: number
  /** Доля прохождения сегмента от 0 до 1. */
  fraction: number
}

/** Индексы шагов, которые меняют файлы: реконструкция, дельта ФС или патч. */
export function changeIndices(steps: readonly ReplayStep[]): number[] {
  const indices: number[] = []
  steps.forEach((step, index) => {
    if (isFileChange(step)) indices.push(index)
  })
  return indices
}

/**
 * Сжатый таймлайн из выбранных шагов: сегменты идут вплотную, а длительность
 * каждого шага сохраняется. Шаг короче миллисекунды получает длительность 1 мс.
 */
export function buildFocusTimeline(
  steps: readonly ReplayStep[],
  indices: readonly number[],
): FocusTimeline {
  const segments: FocusSegment[] = []
  let cursor = 0
  const ordered = [...new Set(indices)].sort((left, right) => left - right)

  for (const realIndex of ordered) {
    const step = steps[realIndex]
    if (!step) continue
    const duration = Math.max(MIN_FOCUS_SEGMENT_MS, step.durationMs)
    const realEnd = step.startMs + Math.max(0, step.durationMs)
    segments.push({
      realIndex,
      realStart: step.startMs,
      realEnd,
      focusStart: cursor,
      focusEnd: cursor + duration,
    })
    cursor += duration
  }

  return { segments, totalMs: cursor }
}

/**
 * Преобразует время фокус-таймлайна в сегмент, реальный шаг и долю раскрытия.
 * На границе сегментов возвращается следующий сегмент, как `activeStepIndex`.
 */
export function timeAt(
  timeline: FocusTimeline,
  focusTime: number,
): FocusPoint | null {
  const segments = timeline.segments
  if (segments.length === 0) return null

  const time = Number.isFinite(focusTime) ? focusTime : 0
  const clamped = Math.max(0, Math.min(time, timeline.totalMs))

  let index = segments.length - 1
  let low = 0
  let high = segments.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (segments[middle].focusEnd > clamped) {
      index = middle
      high = middle - 1
    } else {
      low = middle + 1
    }
  }

  const segment = segments[index]
  const span = segment.focusEnd - segment.focusStart
  const fraction = span > 0 ? Math.min(1, Math.max(0, (clamped - segment.focusStart) / span)) : 0
  const realSpan = segment.realEnd - segment.realStart
  const realTime = realSpan > 0 ? segment.realStart + fraction * realSpan : segment.realStart

  return {
    segment,
    segmentIndex: index,
    realIndex: segment.realIndex,
    realTime,
    fraction,
  }
}

/** Начало фокусного сегмента для реального шага или `null`, если шага нет в фокусе. */
export function focusStartOf(timeline: FocusTimeline, realIndex: number): number | null {
  const segment = timeline.segments.find((candidate) => candidate.realIndex === realIndex)
  return segment ? segment.focusStart : null
}

/**
 * Ближайший реальный шаг из фокус-таймлайна строго до (`-1`) или после (`1`)
 * указанного шага. Возвращает `null`, если такого шага нет.
 */
export function nearestFocusIndex(
  timeline: FocusTimeline,
  realIndex: number,
  direction: -1 | 1,
): number | null {
  if (direction === -1) {
    let result: number | null = null
    for (const segment of timeline.segments) {
      if (segment.realIndex < realIndex) result = segment.realIndex
      else break
    }
    return result
  }

  for (const segment of timeline.segments) {
    if (segment.realIndex > realIndex) return segment.realIndex
  }
  return null
}
