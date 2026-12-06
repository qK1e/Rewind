import type { FileDelta, FsDelta, Session } from '../model'
import {
  buildSchedule,
  DEFAULT_TIMING,
  isConsoleEvent,
  type ScheduledStep,
  type TimingOptions,
} from './timing'
import { normalizePath, VirtualFs, type FileSeed, type FsMutation } from './virtualFs'
import { clamp01 } from './typing'

export interface ReplayStep extends ScheduledStep {
  fs: FsMutation | null
  fsDelta: FsDelta | null
  seed: FileSeed | null
  conflict: boolean
}

export interface ReplaySnapshot {
  at: number
  files: Map<string, string>
}

export interface Replay {
  session: Session
  steps: ReplayStep[]
  totalMs: number
  snapshots: ReplaySnapshot[]
  finalFiles: Map<string, string>
}

const SNAPSHOT_INTERVAL = 40

export function deltaHasPath(delta: FsDelta | null, path: string | null): boolean {
  if (!delta || !path) return false
  const target = normalizePath(path)
  return delta.files.some((file) => normalizePath(file.path) === target)
}

export function deltaPaths(delta: FsDelta | null): string[] {
  return delta ? delta.files.map((file) => normalizePath(file.path)) : []
}

export function applyFsDelta(files: Map<string, string>, delta: FsDelta): void {
  for (const file of delta.files) {
    const path = normalizePath(file.path)
    if (file.kind === 'delete' || file.after === null) {
      files.delete(path)
      continue
    }
    if (file.binary) continue
    files.set(path, file.after)
  }
}

function applyDeltaFiles(files: Map<string, string>, delta: FsDelta | null): void {
  if (delta) applyFsDelta(files, delta)
}

function syncVirtualFs(fs: VirtualFs, delta: FsDelta | null): void {
  if (!delta) return
  for (const file of delta.files) {
    if (file.kind === 'delete' || file.after === null) {
      fs.forget(file.path)
      continue
    }
    if (file.binary) continue
    fs.reconstruct(file.path, file.after)
  }
}

function applyMutation(
  files: Map<string, string>,
  mutation: FsMutation | null,
  delta: FsDelta | null,
): void {
  if (!mutation || mutation.conflict || deltaHasPath(delta, mutation.path)) return
  files.set(mutation.path, mutation.after)
}

function deltaFile(delta: FsDelta | null, path: string | null): FileDelta | null {
  if (!delta || !path) return null
  const target = normalizePath(path)
  return delta.files.find((file) => normalizePath(file.path) === target) ?? null
}

export function deltaFileForPath(delta: FsDelta | null, path: string | null): FileDelta | null {
  return deltaFile(delta, path)
}

export function buildReplay(session: Session, options: TimingOptions = DEFAULT_TIMING): Replay {
  const schedule = buildSchedule(session.events, options)
  const fs = new VirtualFs()
  const steps: ReplayStep[] = []
  const deltas = new Map((session.fsDeltas ?? []).map((delta) => [delta.eventId, delta]))
  const state = new Map<string, string>()
  const snapshots: ReplaySnapshot[] = [{ at: 0, files: new Map(state) }]

  schedule.forEach((scheduled, index) => {
    const tool = scheduled.event.kind === 'tool' ? scheduled.event.tool : null
    const delta = deltas.get(scheduled.event.id) ?? null
    const seed =
      tool?.name === 'read_file' && tool.content !== undefined
        ? fs.seed(tool.path, tool.content)
        : null
    if (seed) state.set(normalizePath(seed.path), seed.content)

    const mutation = tool ? fs.apply(tool) : null
    const conflict =
      mutation && deltaHasPath(delta, mutation.path) ? false : (mutation?.conflict ?? false)
    applyMutation(state, mutation, delta)
    applyDeltaFiles(state, delta)
    syncVirtualFs(fs, delta)

    steps.push({
      ...scheduled,
      fs: mutation,
      fsDelta: delta,
      seed,
      conflict,
    })

    if ((index + 1) % SNAPSHOT_INTERVAL === 0) {
      snapshots.push({ at: index + 1, files: new Map(state) })
    }
  })

  const last = steps.at(-1)

  return {
    session,
    steps,
    totalMs: last ? last.startMs + last.durationMs : 0,
    snapshots,
    finalFiles: new Map(state),
  }
}

/**
 * Пересобирает расписание готового replay под другие настройки темпа, не
 * трогая файловые мутации и снапшоты. Шаги идут в том же порядке, поэтому
 * метаданные шага просто дополняются новыми временами.
 */
export function retimeReplay(replay: Replay, options: TimingOptions): Replay {
  const schedule = buildSchedule(
    replay.steps.map((step) => step.event),
    options,
  )
  const steps = replay.steps.map((step, index) => ({ ...step, ...schedule[index] }))
  const last = steps.at(-1)

  return {
    ...replay,
    steps,
    totalMs: last ? last.startMs + last.durationMs : 0,
  }
}

/**
 * Переносит позицию из старого расписания в новое с сохранением активного шага
 * и доли внутри него. Так переключение темпа не отбрасывает просмотр назад.
 */
export function retimePosition(previous: Replay, next: Replay, timeMs: number): number {
  if (timeMs >= previous.totalMs) return next.totalMs

  const index = activeStepIndex(previous.steps, timeMs)
  const source = previous.steps[index]
  const target = next.steps[index]
  if (!source || !target) return Math.min(timeMs, next.totalMs)

  const fraction = stepFraction(source, timeMs)
  return Math.min(next.totalMs, target.startMs + fraction * target.durationMs)
}

export function filesAt(replay: Replay, appliedSteps: number): Map<string, string> {
  const target = Math.max(0, Math.min(appliedSteps, replay.steps.length))
  let snapshot = replay.snapshots[0]

  for (const candidate of replay.snapshots) {
    if (candidate.at <= target) snapshot = candidate
    else break
  }

  const files = new Map(snapshot.files)
  for (let index = snapshot.at; index < target; index += 1) {
    const step = replay.steps[index]
    if (step.seed) files.set(normalizePath(step.seed.path), step.seed.content)
    applyMutation(files, step.fs, step.fsDelta)
    applyDeltaFiles(files, step.fsDelta)
  }
  return files
}

export function activeStepIndex(steps: ReplayStep[], timeMs: number): number {
  let low = 0
  let high = steps.length - 1
  let result = -1

  while (low <= high) {
    const middle = (low + high) >> 1
    if (steps[middle].startMs <= timeMs) {
      result = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  return result
}

export function stepFraction(step: ReplayStep, timeMs: number): number {
  if (step.durationMs <= 0) return 1
  return clamp01((timeMs - step.startMs) / step.durationMs)
}

export function isConsoleStep(step: ScheduledStep): boolean {
  return isConsoleEvent(step.event)
}

export function revealFraction(step: ScheduledStep, timeMs: number): number {
  if (step.revealMs <= 0) return 1
  return clamp01((timeMs - step.startMs) / step.revealMs)
}

export function isFileChange(step: ReplayStep): boolean {
  const patched =
    step.event.kind === 'tool' && (step.event.patchChanges?.length ?? 0) > 0
  return (
    (step.fsDelta?.files.length ?? 0) > 0 || step.fs !== null || patched || hasCellChange(step)
  )
}

function hasCellChange(step: ReplayStep): boolean {
  return (
    step.event.kind === 'tool' &&
    step.event.tool.name === 'notebook_edit' &&
    (step.event.tool.oldSource !== undefined || step.event.tool.newSource !== undefined)
  )
}

export function fileChangeIndices(steps: ReplayStep[], path: string | null): number[] {
  if (!path) return []
  const target = normalizePath(path)
  const indices: number[] = []
  steps.forEach((step, index) => {
    const deltaHit = deltaHasPath(step.fsDelta, target)
    const patchHit =
      step.event.kind === 'tool' &&
      (step.event.patchChanges?.some((change) => normalizePath(change.path) === target) ?? false)
    const fsHit = step.fs !== null && normalizePath(step.fs.path) === target
    const notebookHit =
      step.event.kind === 'tool' &&
      step.event.tool.name === 'notebook_edit' &&
      normalizePath(step.event.tool.path) === target &&
      (step.event.tool.oldSource !== undefined || step.event.tool.newSource !== undefined)
    if (deltaHit || patchHit || fsHit || notebookHit) indices.push(index)
  })
  return indices
}

export function sessionChangeIndices(steps: ReplayStep[]): number[] {
  const indices: number[] = []
  steps.forEach((step, index) => {
    if (isFileChange(step)) indices.push(index)
  })
  return indices
}

export function findChangeIndex(
  indices: readonly number[],
  activeIndex: number,
  direction: -1 | 1,
): number | null {
  if (direction === -1) {
    let result: number | null = null
    for (const index of indices) {
      if (index < activeIndex) result = index
      else break
    }
    return result
  }

  for (const index of indices) {
    if (index > activeIndex) return index
  }
  return null
}

export function adjacentStepIndex(
  steps: readonly unknown[],
  activeIndex: number,
  direction: -1 | 1,
): number | null {
  const next = activeIndex + direction
  if (next < 0 || next >= steps.length) return null
  return next
}
