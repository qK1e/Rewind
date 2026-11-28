import type { OpencodeRawSession } from '../adapters/opencode'
import type { Replay } from '../engine/replay'
import type { FsDelta, Session, SessionReconstruction, SessionSource } from '../model'

/** Источники, которые приходят в pipeline готовым текстом лога. */
export type TextSource = Exclude<SessionSource, 'opencode'>

export interface PreparedTextFile {
  fileName: string
  text: string
}

/**
 * Запрос на подготовку сессии. Содержит только данные: получение данных через
 * `invoke` остаётся в `sessionLoader`, поэтому запрос можно передать в worker.
 */
export type PrepareRequest =
  | {
      kind: 'text'
      source: TextSource
      fileName: string
      text: string
      /** Дополнительные rollout-файлы Codex-субагентов. */
      children?: PreparedTextFile[]
    }
  | {
      kind: 'opencode'
      raw: OpencodeRawSession
      deltas: FsDelta[]
      /** Заполняется, когда дельты не удалось получить из снапшотов. */
      reconstruction?: SessionReconstruction
    }
  | {
      kind: 'session'
      session: Session
    }

export interface PreparedSession {
  session: Session
  replay: Replay
}

export type PrepareResponse =
  | { requestId: number; ok: true; result: PreparedSession }
  | { requestId: number; ok: false; error: string }
