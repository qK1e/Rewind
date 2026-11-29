import {
  firstChangedDeltaIndex,
  firstChangedEvent,
  OpencodeLiveSessionBuilder,
  TextLiveSessionBuilder,
} from '../live/liveSessionBuilder'
import { ReplayBuilder, toLiveUpdate } from '../live/replayBuilder'
import type { LivePollData, LiveUpdate } from '../live/types'
import type { Session } from '../model'
import type { PrepareRequest } from './protocol'

interface TextState {
  kind: 'text'
  builder: TextLiveSessionBuilder
  previous: Session
  replay: ReplayBuilder
}

interface OpencodeState {
  kind: 'opencode'
  builder: OpencodeLiveSessionBuilder
  previous: Session
  replay: ReplayBuilder
}

type LiveState = TextState | OpencodeState

export interface LiveInitResult {
  sessionId: string
  totalMs: number
  steps: number
}

export interface LiveHandler {
  init(request: PrepareRequest): LiveInitResult
  poll(data: LivePollData): LiveUpdate | null
}

function metaSignature(session: Session): string {
  return JSON.stringify({
    id: session.id,
    source: session.source,
    title: session.title,
    directory: session.directory,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    threadId: session.threadId,
    threadSource: session.threadSource,
    agent: session.agent,
    reconstruction: session.reconstruction,
  })
}

/**
 * Состояние live-разбора. Хранит накопленные записи/строки между опросами,
 * поэтому уже обработанные данные источника повторно не читаются.
 */
export function createLiveHandler(): LiveHandler {
  let state: LiveState | null = null

  function init(request: PrepareRequest): LiveInitResult {
    if (request.kind === 'text') {
      if (request.source !== 'codex' && request.source !== 'claude') {
        throw new Error(`source ${request.source} does not support live mode`)
      }
      const builder = new TextLiveSessionBuilder()
      builder.init(request)
      const session = builder.build()
      state = {
        kind: 'text',
        builder,
        previous: session,
        replay: new ReplayBuilder(session),
      }
      return { sessionId: session.id, totalMs: state.replay.replay.totalMs, steps: session.events.length }
    }

    if (request.kind === 'opencode') {
      const builder = new OpencodeLiveSessionBuilder()
      builder.init(request)
      const session = builder.build()
      state = {
        kind: 'opencode',
        builder,
        previous: session,
        replay: new ReplayBuilder(session),
      }
      return { sessionId: session.id, totalMs: state.replay.replay.totalMs, steps: session.events.length }
    }

    throw new Error('session snapshots do not support live mode')
  }

  function poll(data: LivePollData): LiveUpdate | null {
    const current = state
    if (!current) throw new Error('live session is not initialized')

    let next: Session
    if (current.kind === 'text') {
      if (data.kind !== 'text') throw new Error('live update kind mismatch')
      for (const file of data.files) current.builder.addChunk(file.fileName, file.text)
      next = current.builder.build()
    } else {
      if (data.kind !== 'opencode') throw new Error('live update kind mismatch')
      current.builder.apply(data.delta, data.deltas, data.reconstruction)
      next = current.builder.build()
    }

    const eventChangedFrom = firstChangedEvent(current.previous.events, next.events)
    const deltaChangedFrom = firstChangedDeltaIndex(
      current.previous.fsDeltas,
      next.fsDeltas,
      next.events,
    )
    const changedFrom =
      deltaChangedFrom === null ? eventChangedFrom : Math.min(eventChangedFrom, deltaChangedFrom)
    const metaChanged = metaSignature(current.previous) !== metaSignature(next)

    if (!metaChanged && changedFrom >= next.events.length && next.events.length === current.previous.events.length) {
      return null
    }

    const replay = current.replay.update(next, changedFrom)
    current.previous = next

    return toLiveUpdate(replay, changedFrom)
  }

  return { init, poll }
}