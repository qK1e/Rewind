import type { ReplayStep } from '../core/engine/replay'
import type { SessionMeta, SessionModel, SessionModelSwitch, SessionUsage } from '../core/model'

/**
 * Сегмент работы одной модели: от старта сессии или смены модели до следующей
 * смены (либо конца сессии). Метрики накапливаются по шагам replay.
 */
export interface SessionModelSegment {
  model: SessionModel
  /** Индекс первого шага сегмента в `replay.steps`; -1, если шагов нет. */
  firstStepIndex: number
  stepCount: number
  toolCount: number
  durationMs: number
  usage?: SessionUsage
}

const USAGE_KEYS = [
  'inputTokens',
  'outputTokens',
  'reasoningTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cost',
] as const

function addUsage(base: SessionUsage | undefined, next: SessionUsage): SessionUsage {
  const result: SessionUsage = { ...base }
  for (const key of USAGE_KEYS) {
    const value = next[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = (result[key] ?? 0) + value
    }
  }
  return result
}

/**
 * Хронология моделей сессии: исходная модель (время `-Infinity`, чтобы метка
 * встала в самое начало ленты) и каждая смена по времени переключения.
 */
export function modelTimeline(session: SessionMeta): SessionModelSwitch[] {
  const timeline: SessionModelSwitch[] = []
  const initial = session.models?.[0] ?? session.model
  if (initial) timeline.push({ ts: Number.NEGATIVE_INFINITY, model: initial })
  for (const entry of session.modelSwitches ?? []) timeline.push(entry)
  return timeline
}

/**
 * Разбивает шаги сессии по сегментам моделей. Шаг относится к последней смене,
 * время которой не позже времени шага. Расход суммируется по шагам, поэтому
 * заполняется только у источников с пошаговым расходом (например, opencode v2).
 */
export function buildModelSegments(
  session: SessionMeta,
  steps: ReadonlyArray<ReplayStep>,
): SessionModelSegment[] {
  const timeline = modelTimeline(session)
  if (timeline.length === 0) return []
  const boundaries = timeline.map((entry) => entry.ts)

  const segments: SessionModelSegment[] = timeline.map((entry) => ({
    model: entry.model,
    firstStepIndex: -1,
    stepCount: 0,
    toolCount: 0,
    durationMs: 0,
  }))
  const firstTs: Array<number | undefined> = timeline.map(() => undefined)
  const lastTs: Array<number | undefined> = timeline.map(() => undefined)
  const usage: Array<SessionUsage | undefined> = timeline.map(() => undefined)

  steps.forEach((step, index) => {
    const ts = step.event.ts
    let segment = 0
    for (let i = 1; i < boundaries.length; i += 1) {
      if (ts >= boundaries[i]) segment = i
      else break
    }

    const target = segments[segment]
    target.stepCount += 1
    if (step.event.kind === 'tool') target.toolCount += 1
    if (target.firstStepIndex < 0) target.firstStepIndex = index
    if (firstTs[segment] === undefined || ts < firstTs[segment]!) firstTs[segment] = ts
    if (lastTs[segment] === undefined || ts > lastTs[segment]!) lastTs[segment] = ts
    if (step.event.usage) usage[segment] = addUsage(usage[segment], step.event.usage)
  })

  return segments.map((segment, index) => {
    const first = firstTs[index]
    const last = lastTs[index]
    return {
      ...segment,
      durationMs:
        first !== undefined && last !== undefined ? Math.max(0, last - first) : 0,
      usage: usage[index],
    }
  })
}
