import type { LivePollData, LiveUpdate } from '../live/types'
import type { PrepareRequest } from './protocol'

export interface LiveInitMessage {
  type: 'init'
  requestId: number
  request: PrepareRequest
}

export interface LivePollMessage {
  type: 'poll'
  requestId: number
  data: LivePollData
}

export type LiveRequestMessage = LiveInitMessage | LivePollMessage

export type LiveResponse =
  | {
      type: 'init'
      requestId: number
      ok: true
      result: { sessionId: string; totalMs: number; steps: number }
    }
  | { type: 'init'; requestId: number; ok: false; error: string }
  | { type: 'poll'; requestId: number; ok: true; update: LiveUpdate | null }
  | { type: 'poll'; requestId: number; ok: false; error: string }