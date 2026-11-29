import type { FsDelta, Session } from '../model'
import {
  buildSchedule,
  DEFAULT_TIMING,
  type ScheduledStep,
  type TimingOptions,
} from '../engine/timing'
import {
  applyFsDelta,
  deltaHasPath,
  type Replay,
  type ReplaySnapshot,
  type ReplayStep,
} from '../engine/replay'
import { normalizePath, VirtualFs, type FileSeed, type FsMutation } from '../engine/virtualFs'
import type { LiveUpdate } from './types'

const SNAPSHOT_INTERVAL = 40

/** Преобразует результат построителя в пакет обновления для плеера. */
export function toLiveUpdate(
  replay: Replay,
  changedFrom: number,
  readAt: number = Date.now(),
): LiveUpdate {
  return {
    changedFrom,
    session: replay.session,
    steps: replay.steps,
    snapshots: replay.snapshots,
    finalFiles: replay.finalFiles,
    totalMs: replay.totalMs,
    diagnostics: {
      changedFrom,
      changedEvents:
        changedFrom >= replay.session.events.length
          ? 0
          : replay.session.events.length - changedFrom,
      readAt,
    },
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

/**
 * Инкрементальный построитель replay. Начальное построение эквивалентно
 * `buildReplay`; обновление пересобирает только суффикс от ближайшего снапшота.
 */
export class ReplayBuilder {
  private session: Session
  private steps: ReplayStep[] = []
  private snapshots: ReplaySnapshot[] = [{ at: 0, files: new Map() }]
  private state = new Map<string, string>()
  private fs = new VirtualFs()
  private deltas = new Map<string, FsDelta>()
  private readonly options: TimingOptions

  constructor(
    session: Session,
    options: TimingOptions = DEFAULT_TIMING,
  ) {
    this.options = options
    this.session = session
    this.deltas = new Map((session.fsDeltas ?? []).map((delta) => [delta.eventId, delta]))
    this.rebuildAll()
  }

  get replay(): Replay {
    return this.buildReplayResult()
  }

  /**
   * Применяет новую версию сессии. `changedFrom` — первый изменённый или
   * добавленный индекс события; `0` требует полной пересборки.
   */
  update(session: Session, changedFrom: number): Replay {
    this.session = session
    this.deltas = new Map((session.fsDeltas ?? []).map((delta) => [delta.eventId, delta]))

    const count = session.events.length
    const previousCount = this.steps.length
    let from = Math.max(0, Math.min(changedFrom, count))
    // В режиме реального времени длительность последнего шага префикса зависит
    // от первого события суффикса, поэтому пересобираем на один шаг раньше.
    if (this.options.mode === 'real' && from > 0) from = Math.min(previousCount, from - 1)

    if (from === 0) this.rebuildAll()
    else this.rebuildSuffix(from)

    return this.buildReplayResult()
  }

  private buildReplayResult(): Replay {
    const last = this.steps.at(-1)
    return {
      session: this.session,
      steps: this.steps,
      totalMs: last ? last.startMs + last.durationMs : 0,
      snapshots: this.snapshots,
      finalFiles: new Map(this.state),
    }
  }

  private rebuildAll(): void {
    this.steps = []
    this.snapshots = [{ at: 0, files: new Map() }]
    this.state = new Map()
    this.fs = new VirtualFs()
    this.appendEvents(0)
  }

  private rebuildSuffix(from: number): void {
    this.restore(from)
    this.appendEvents(from)
  }

  /** Восстанавливает состояние на границе `at`, начиная с ближайшего снапшота. */
  private restore(at: number): void {
    let snapshot = this.snapshots[0]
    for (const candidate of this.snapshots) {
      if (candidate.at <= at) snapshot = candidate
      else break
    }

    this.state = new Map(snapshot.files)
    this.fs = new VirtualFs()
    for (const [path, content] of this.state) this.fs.reconstruct(path, content)
    this.snapshots = this.snapshots.filter((candidate) => candidate.at <= snapshot.at)

    for (let index = snapshot.at; index < at; index += 1) {
      const step = this.steps[index]
      if (!step) break
      this.applyRecordedStep(step)
    }
    this.steps.length = Math.min(this.steps.length, at)
  }

  private applyRecordedStep(step: ReplayStep): void {
    if (step.seed) {
      this.fs.seed(step.seed.path, step.seed.content)
      this.state.set(normalizePath(step.seed.path), step.seed.content)
    }
    if (step.event.kind === 'tool') this.fs.apply(step.event.tool)
    applyMutation(this.state, step.fs, step.fsDelta)
    if (step.fsDelta) applyFsDelta(this.state, step.fsDelta)
    syncVirtualFs(this.fs, step.fsDelta)
  }

  private appendEvents(from: number): void {
    const events = this.session.events
    const schedule = buildSchedule(events.slice(from), this.options)
    const previous = from > 0 ? this.steps[from - 1] : null
    const startOffset = previous ? previous.startMs + previous.durationMs : 0

    const built: ReplayStep[] = []
    schedule.forEach((scheduled, offset) => {
      const index = from + offset
      const step = this.buildStep(scheduled, startOffset)
      built.push(step)
      if ((index + 1) % SNAPSHOT_INTERVAL === 0) {
        this.snapshots.push({ at: index + 1, files: new Map(this.state) })
      }
    })

    this.steps = [...this.steps.slice(0, from), ...built]
  }

  private buildStep(scheduled: ScheduledStep, startOffset: number): ReplayStep {
    const event = scheduled.event
    const tool = event.kind === 'tool' ? event.tool : null
    const delta = this.deltas.get(event.id) ?? null

    let seed: FileSeed | null = null
    if (tool?.name === 'read_file' && tool.content !== undefined) {
      seed = this.fs.seed(tool.path, tool.content)
      if (seed) this.state.set(normalizePath(seed.path), seed.content)
    }

    const mutation = tool ? this.fs.apply(tool) : null
    const conflict =
      mutation && deltaHasPath(delta, mutation.path) ? false : (mutation?.conflict ?? false)
    applyMutation(this.state, mutation, delta)
    if (delta) applyFsDelta(this.state, delta)
    syncVirtualFs(this.fs, delta)

    return {
      event,
      startMs: scheduled.startMs + startOffset,
      durationMs: scheduled.durationMs,
      revealMs: scheduled.revealMs,
      fs: mutation,
      fsDelta: delta,
      seed,
      conflict,
    }
  }
}