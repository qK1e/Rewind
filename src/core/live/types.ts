import type {
  OpencodeLocationSwitch,
  OpencodeRawMessage,
  OpencodeRawPart,
  OpencodeRawSession,
  OpencodeRawSessionDetail,
} from '../adapters/opencode'
import type { ReplaySnapshot, ReplayStep } from '../engine/replay'
import type { FsDelta, Session, SessionReconstruction } from '../model'
import type { PrepareRequest } from '../pipeline/protocol'

/** Источники, для которых доступно инкрементальное дочитывание. */
export type LiveSourceName = 'codex' | 'claude' | 'opencode'

export interface FileVersion {
  size: number
  mtimeMs: number
}

export interface OpencodeVersion {
  schema: 'v1' | 'v2'
  timeUpdated: number
  messageCount: number
  partCount: number
  totalLength: number
  maxUpdated: number
}

export type LiveVersion =
  | { kind: 'text'; fingerprint: string; file: FileVersion }
  | { kind: 'codex'; fingerprint: string; files: Record<string, FileVersion> }
  | { kind: 'opencode'; fingerprint: string; opencode: OpencodeVersion }

export type LiveErrorKind =
  | 'source-unavailable'
  | 'source-rewritten'
  | 'read-failed'
  | 'parse-failed'

/** Ошибка live-источника с типизированной причиной. */
export class LiveSourceError extends Error {
  readonly kind: LiveErrorKind

  constructor(kind: LiveErrorKind, message: string) {
    super(message)
    this.name = 'LiveSourceError'
    this.kind = kind
  }

  /** Разбирает ошибку `invoke` вида `source-unavailable: …` и сохраняет тип. */
  static from(cause: unknown): LiveSourceError {
    if (cause instanceof LiveSourceError) return cause
    const message = cause instanceof Error ? cause.message : String(cause)
    const separator = message.indexOf(':')
    const prefix = separator > 0 ? message.slice(0, separator) : ''
    const kinds: LiveErrorKind[] = [
      'source-unavailable',
      'source-rewritten',
      'read-failed',
      'parse-failed',
    ]
    const kind = kinds.find((candidate) => candidate === prefix) ?? 'read-failed'
    return new LiveSourceError(kind, message)
  }
}

export interface LiveTextFileUpdate {
  fileName: string
  text: string
}

/** Изменённый фрагмент сессии opencode, пришедший из Rust. */
export interface OpencodeSessionDelta {
  schema: 'v1' | 'v2'
  full: boolean
  session: OpencodeRawSessionDetail
  messages: OpencodeRawMessage[]
  parts: OpencodeRawPart[]
  locations?: OpencodeLocationSwitch[]
}

export type LivePollData =
  | {
      kind: 'text'
      source: 'codex' | 'claude'
      full: boolean
      files: LiveTextFileUpdate[]
    }
  | {
      kind: 'opencode'
      full: boolean
      delta: OpencodeSessionDelta
      deltas: FsDelta[]
      reconstruction?: SessionReconstruction
    }

export interface LiveSessionSource {
  readonly source: LiveSourceName
  /** Дешёвая проверка версии источника. */
  probe(): Promise<LiveVersion>
  /** Полное чтение при включении режима; задаёт начальную позицию чтения. */
  initialRequest(): Promise<PrepareRequest>
  /** Дочитывает данные после последнего успешного чтения. */
  readUpdate(version: LiveVersion): Promise<LivePollData>
  close(): void
}

/** Описание открытой сессии, достаточное для создания live-источника. */
export type LiveSourceDescriptor =
  | { source: 'opencode'; id: string }
  | { source: 'codex'; id: string; threadId?: string }
  | { source: 'claude'; id: string }

export interface LiveDiagnostics {
  changedFrom: number
  changedEvents: number
  readAt: number
}

/** Обновление, которое плеер применяет без перезагрузки сессии. */
export interface LiveUpdate {
  changedFrom: number
  session: Session
  steps: ReplayStep[]
  snapshots: ReplaySnapshot[]
  finalFiles: Map<string, string>
  totalMs: number
  diagnostics: LiveDiagnostics
}

export function isLiveSourceError(cause: unknown): cause is LiveSourceError {
  return cause instanceof LiveSourceError
}

export type { OpencodeRawSession }