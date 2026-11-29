import {
  buildOpencodeSnapshotPlan,
  type OpencodeLocationSwitch,
  type OpencodeRawMessage,
  type OpencodeRawPart,
  type OpencodeRawSession,
  type OpencodeRawSessionDetail,
  type OpencodeSnapshotPlan,
  type OpencodeSnapshotStep,
} from '../adapters/opencode'
import type { FsDelta, SessionReconstruction } from '../model'
import type { PrepareRequest } from '../pipeline/protocol'
import { tauriLiveTransport, type LiveTransport, type SnapshotDeltaBatch } from './transport'
import {
  LiveSourceError,
  type LivePollData,
  type LiveSessionSource,
  type LiveVersion,
  type OpencodeSessionDelta,
  type OpencodeVersion,
} from './types'

function stepSignature(step: OpencodeSnapshotStep): string {
  return JSON.stringify([step.beforeTree, step.afterTree, step.files, step.worktree])
}

function mergeLocations(
  previous: OpencodeLocationSwitch[],
  incoming: OpencodeLocationSwitch[] | undefined,
  replace: boolean,
): OpencodeLocationSwitch[] {
  if (!incoming) return replace ? [] : previous
  if (replace) return [...incoming]
  const seen = new Set(previous.map((entry) => `${entry.time}|${entry.from}|${entry.to}`))
  const merged = [...previous]
  for (const entry of incoming) {
    const key = `${entry.time}|${entry.from}|${entry.to}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(entry)
  }
  return merged.sort((a, b) => a.time - b.time)
}

/**
 * Источник opencode: v2 дочитывает строки по `time_updated`, v1 перечитывается
 * целиком. Дельты ФС запрашиваются в главном потоке только для изменившихся
 * шагов; при их отсутствии replay использует патч-фолбэк события.
 */
export class OpencodeLiveSource implements LiveSessionSource {
  readonly source = 'opencode' as const
  private schema: 'v1' | 'v2' = 'v2'
  private detail: OpencodeRawSessionDetail | null = null
  private messages = new Map<string, OpencodeRawMessage>()
  private parts = new Map<string, OpencodeRawPart>()
  private locations: OpencodeLocationSwitch[] = []
  private deltas = new Map<string, FsDelta>()
  private snapshotSteps = new Map<string, OpencodeSnapshotStep>()
  private reconstruction: SessionReconstruction | undefined
  // Версия, до которой данные уже прочитаны. Не путать с версией из probe():
  // `since` должен указывать на прошлое чтение, иначе запрос не вернёт новые строки.
  private cursor: OpencodeVersion | null = null
  private readonly sessionId: string
  private readonly transport: LiveTransport

  constructor(sessionId: string, transport: LiveTransport = tauriLiveTransport) {
    this.sessionId = sessionId
    this.transport = transport
  }

  async probe(): Promise<LiveVersion> {
    const opencode = await this.guard(() => this.transport.opencodeVersion(this.sessionId))
    return {
      kind: 'opencode',
      fingerprint: [
        opencode.schema,
        opencode.timeUpdated,
        opencode.messageCount,
        opencode.partCount,
        opencode.totalLength,
        opencode.maxUpdated,
      ].join(':'),
      opencode,
    }
  }

  async initialRequest(): Promise<PrepareRequest> {
    // Версия берётся до полного чтения: строки, появившиеся между вызовами,
    // будут дочитаны первым опросом, а upsert по id не даст дублей.
    const version = await this.guard(() => this.transport.opencodeVersion(this.sessionId))
    const raw = await this.guard(() => this.transport.loadOpencode(this.sessionId))
    this.applyRaw(raw, true)
    this.cursor = version

    const plan = buildOpencodeSnapshotPlan(raw)
    const batch = plan ? await this.transport.snapshotDeltas(plan) : { steps: [] }
    this.applyBatch(plan, batch, true)

    return {
      kind: 'opencode',
      raw,
      deltas: [...this.deltas.values()],
      reconstruction: this.reconstruction,
    }
  }

  async readUpdate(version: LiveVersion): Promise<LivePollData> {
    if (version.kind !== 'opencode') {
      throw new LiveSourceError('read-failed', 'live version does not belong to an opencode source')
    }

    const delta = await this.guard(() =>
      this.transport.opencodeSince(this.sessionId, this.cursor ?? version.opencode),
    )
    this.cursor = version.opencode
    this.applyDelta(delta)

    const plan = buildOpencodeSnapshotPlan(this.raw())
    const changedSteps = plan
      ? plan.steps.filter(
          (step) => this.snapshotSteps.get(step.eventId) === undefined ||
            stepSignature(this.snapshotSteps.get(step.eventId) as OpencodeSnapshotStep) !==
              stepSignature(step),
        )
      : []
    const batch = plan && changedSteps.length > 0
      ? await this.transport.snapshotDeltas({ ...plan, steps: changedSteps })
      : { steps: [] }

    const previous = new Map(this.deltas)
    this.applyBatch(plan, batch, delta.full)
    const changedDeltas = [...this.deltas.entries()]
      .filter(([eventId, value]) => previous.get(eventId) !== value)
      .map(([, value]) => value)

    if (delta.full) {
      // Полное перечитывание: worker начинает с чистого состояния.
      this.reconstruction = batch.unavailable
        ? { status: 'unavailable', reason: batch.unavailable }
        : undefined
      return {
        kind: 'opencode',
        full: true,
        delta,
        deltas: [...this.deltas.values()],
        reconstruction: this.reconstruction,
      }
    }

    return {
      kind: 'opencode',
      full: false,
      delta,
      deltas: changedDeltas,
      reconstruction: this.reconstruction,
    }
  }

  close(): void {
    this.messages.clear()
    this.parts.clear()
    this.deltas.clear()
    this.snapshotSteps.clear()
    this.locations = []
    this.detail = null
    this.cursor = null
    this.reconstruction = undefined
  }

  private async guard<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task()
    } catch (cause) {
      throw LiveSourceError.from(cause)
    }
  }

  private applyRaw(raw: OpencodeRawSession, replace: boolean): void {
    if (replace) {
      this.messages.clear()
      this.parts.clear()
      this.locations = []
      this.deltas.clear()
      this.snapshotSteps.clear()
      this.reconstruction = undefined
    }
    this.schema = raw.schema === 'v1' ? 'v1' : 'v2'
    this.detail = raw.session
    for (const message of raw.messages) this.messages.set(message.id, message)
    for (const part of raw.parts) this.parts.set(part.id, part)
    this.locations = mergeLocations(this.locations, raw.locations, replace)
  }

  private applyDelta(delta: OpencodeSessionDelta): void {
    if (delta.full) {
      this.messages.clear()
      this.parts.clear()
      this.deltas.clear()
      this.snapshotSteps.clear()
      this.locations = []
    }
    this.schema = delta.schema
    this.detail = delta.session
    for (const message of delta.messages) this.messages.set(message.id, message)
    for (const part of delta.parts) this.parts.set(part.id, part)
    this.locations = mergeLocations(this.locations, delta.locations, delta.full)
  }

  private raw(): OpencodeRawSession {
    return {
      schema: this.schema,
      session: this.detail ?? { id: this.sessionId },
      messages: [...this.messages.values()],
      parts: [...this.parts.values()],
      locations: this.locations,
    }
  }

  private applyBatch(
    plan: OpencodeSnapshotPlan | null,
    batch: SnapshotDeltaBatch,
    replace: boolean,
  ): void {
    if (replace) {
      this.deltas.clear()
      this.snapshotSteps.clear()
    }
    if (plan) {
      for (const step of plan.steps) this.snapshotSteps.set(step.eventId, step)
    }
    for (const step of batch.steps) {
      const files = step.files.filter((file) => !file.binary || file.kind === 'delete')
      if (files.length > 0) this.deltas.set(step.eventId, { eventId: step.eventId, files })
    }

    const planIds = new Set(plan?.steps.map((step) => step.eventId) ?? [])
    for (const eventId of [...this.deltas.keys()]) {
      if (!planIds.has(eventId)) this.deltas.delete(eventId)
    }
    this.reconstruction = batch.unavailable
      ? { status: 'unavailable', reason: batch.unavailable }
      : batch.steps.length > 0
        ? undefined
        : this.reconstruction
  }
}