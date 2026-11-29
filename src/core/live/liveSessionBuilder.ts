import { parseClaudeRecords } from '../adapters/claude'
import { parseCodexRecords } from '../adapters/codex'
import { mergeCodexSessions } from '../adapters/codexSubagents'
import {
  parseOpencodeSession,
  type OpencodeLocationSwitch,
  type OpencodeRawMessage,
  type OpencodeRawPart,
  type OpencodeRawSession,
  type OpencodeRawSessionDetail,
} from '../adapters/opencode'
import { buildClaudeRecordsSession, buildCodexRecordsSession } from '../pipeline/prepareSession'
import type { PrepareRequest } from '../pipeline/protocol'
import type {
  FsDelta,
  Session,
  SessionEvent,
  SessionReconstruction,
} from '../model'
import { JsonlTailParser } from './tailParser'
import type { OpencodeSessionDelta } from './types'

function parseRecords(source: 'codex' | 'claude', text: string): unknown[] {
  return source === 'codex' ? parseCodexRecords(text) : parseClaudeRecords(text)
}

/** Инкрементальная сборка Codex/Claude из накопленных записей. */
export class TextLiveSessionBuilder {
  private records = new Map<string, unknown[]>()
  private parsers = new Map<string, JsonlTailParser>()
  private rootFileName = ''
  private source: 'codex' | 'claude' = 'claude'

  init(request: Extract<PrepareRequest, { kind: 'text' }>): void {
    this.source = request.source === 'codex' ? 'codex' : 'claude'
    this.rootFileName = request.fileName
    this.records.clear()
    this.parsers.clear()
    this.addFull(request.fileName, request.text)
    for (const child of request.children ?? []) this.addFull(child.fileName, child.text)
  }

  addFull(fileName: string, text: string): void {
    this.records.set(fileName, parseRecords(this.source, text))
    this.parsers.set(fileName, new JsonlTailParser())
  }

  addChunk(fileName: string, text: string): void {
    let parser = this.parsers.get(fileName)
    if (!parser) {
      parser = new JsonlTailParser()
      this.parsers.set(fileName, parser)
    }
    const incoming = parser.push(text)
    if (incoming.length === 0) return
    const list = this.records.get(fileName) ?? []
    list.push(...incoming)
    this.records.set(fileName, list)
  }

  build(): Session {
    if (this.source === 'claude') {
      return buildClaudeRecordsSession(this.rootFileName, this.records.get(this.rootFileName) ?? [])
    }

    const rootFileName = this.rootFileName
    const root = buildCodexRecordsSession(rootFileName, this.records.get(rootFileName) ?? [])
    const children = [...this.records.keys()]
      .filter((fileName) => fileName !== rootFileName)
      .map((fileName) => buildCodexRecordsSession(fileName, this.records.get(fileName) ?? []))
    return mergeCodexSessions(root, children)
  }
}

/** Инкрементальная сборка opencode из накопленных строк. */
export class OpencodeLiveSessionBuilder {
  private schema: 'v1' | 'v2' = 'v2'
  private detail: OpencodeRawSessionDetail | null = null
  private messages = new Map<string, OpencodeRawMessage>()
  private parts = new Map<string, OpencodeRawPart>()
  private locations: OpencodeLocationSwitch[] = []
  private deltas = new Map<string, FsDelta>()
  private reconstruction: SessionReconstruction | undefined

  init(request: Extract<PrepareRequest, { kind: 'opencode' }>): void {
    this.schema = request.raw.schema === 'v1' ? 'v1' : 'v2'
    this.detail = request.raw.session
    this.messages.clear()
    this.parts.clear()
    this.deltas.clear()
    this.locations = [...(request.raw.locations ?? [])]
    for (const message of request.raw.messages) this.messages.set(message.id, message)
    for (const part of request.raw.parts) this.parts.set(part.id, part)
    for (const delta of request.deltas) this.deltas.set(delta.eventId, delta)
    this.reconstruction = request.reconstruction
  }

  apply(
    delta: OpencodeSessionDelta,
    deltas: FsDelta[],
    reconstruction: SessionReconstruction | undefined,
  ): void {
    if (delta.full) {
      this.messages.clear()
      this.parts.clear()
      this.deltas.clear()
      this.locations = []
      this.reconstruction = undefined
    }
    this.schema = delta.schema
    this.detail = delta.session
    for (const message of delta.messages) this.messages.set(message.id, message)
    for (const part of delta.parts) this.parts.set(part.id, part)
    if (delta.locations) {
      const seen = new Set(this.locations.map((entry) => `${entry.time}|${entry.from}|${entry.to}`))
      for (const entry of delta.locations) {
        const key = `${entry.time}|${entry.from}|${entry.to}`
        if (seen.has(key)) continue
        seen.add(key)
        this.locations.push(entry)
      }
      this.locations.sort((a, b) => a.time - b.time)
    }
    for (const entry of deltas) this.deltas.set(entry.eventId, entry)
    if (reconstruction) this.reconstruction = reconstruction
  }

  build(): Session {
    const raw: OpencodeRawSession = {
      schema: this.schema,
      session: this.detail ?? { id: '' },
      messages: [...this.messages.values()],
      parts: [...this.parts.values()],
      locations: this.locations,
    }
    const session = parseOpencodeSession(raw)
    if (this.deltas.size > 0) session.fsDeltas = [...this.deltas.values()]
    if (this.reconstruction) session.reconstruction = this.reconstruction
    return session
  }
}

/** Первый индекс, начиная с которого события отличаются. */
export function firstChangedEvent(
  previous: readonly SessionEvent[],
  next: readonly SessionEvent[],
): number {
  const limit = Math.min(previous.length, next.length)
  for (let index = 0; index < limit; index += 1) {
    if (JSON.stringify(previous[index]) !== JSON.stringify(next[index])) return index
  }
  return limit
}

/** Первый индекс события, у которого изменилась или появилась дельта ФС. */
export function firstChangedDeltaIndex(
  previous: readonly FsDelta[] | undefined,
  next: readonly FsDelta[] | undefined,
  events: readonly SessionEvent[],
): number | null {
  const known = new Map((previous ?? []).map((delta) => [delta.eventId, delta]))
  let first: number | null = null
  for (const delta of next ?? []) {
    const before = known.get(delta.eventId)
    if (before && JSON.stringify(before) === JSON.stringify(delta)) continue
    const index = events.findIndex((event) => event.id === delta.eventId)
    if (index < 0) continue
    first = first === null ? index : Math.min(first, index)
  }
  return first
}