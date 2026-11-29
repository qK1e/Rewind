import { describe, expect, it } from 'vitest'
import type { OpencodeRawSession } from '../../adapters/opencode'
import {
  firstChangedDeltaIndex,
  firstChangedEvent,
  OpencodeLiveSessionBuilder,
  TextLiveSessionBuilder,
} from '../liveSessionBuilder'
import { createLiveHandler } from '../../pipeline/session-live.handler'
import type { PrepareRequest } from '../../pipeline/protocol'

function codexLine(record: unknown): string {
  return `${JSON.stringify(record)}\n`
}

const rootLine = codexLine({
  timestamp: '2026-11-29T10:00:00.000Z',
  type: 'session_meta',
  payload: { id: 'codex-live', cwd: 'C:\\work' },
})
const userLine = codexLine({
  timestamp: '2026-11-29T10:00:01.000Z',
  type: 'response_item',
  payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'task' }] },
})
const assistantLine = codexLine({
  timestamp: '2026-11-29T10:00:02.000Z',
  type: 'response_item',
  payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done' }] },
})
const claudeAssistantLine = `${JSON.stringify({
  uuid: 'claude-1',
  sessionId: 'claude-live',
  timestamp: '2026-11-29T10:00:02.000Z',
  type: 'assistant',
  message: { role: 'assistant', content: 'done' },
})}\n`

describe('firstChangedEvent', () => {
  it('finds the first changed, added or removed event', () => {
    const base = [
      { kind: 'user_message' as const, id: 'a', ts: 1, text: 'a' },
      { kind: 'assistant_message' as const, id: 'b', ts: 2, text: 'b' },
    ]
    expect(firstChangedEvent(base, base)).toBe(2)
    expect(
      firstChangedEvent(base, [...base, { kind: 'reasoning', id: 'c', ts: 3, text: 'c' }]),
    ).toBe(2)
    expect(
      firstChangedEvent(base, [{ ...base[0] }, { ...base[1], text: 'changed' }]),
    ).toBe(1)
    expect(firstChangedEvent(base, [base[0]])).toBe(1)
  })
})

describe('TextLiveSessionBuilder', () => {
  it('continues parsing from the previous line and matches full preparation', () => {
    const builder = new TextLiveSessionBuilder()
    builder.init({
      kind: 'text',
      source: 'codex',
      fileName: 'root.jsonl',
      text: `${rootLine}${userLine}`,
    })

    const first = builder.build()
    expect(first.events.map((event) => event.kind)).toEqual(['user_message'])

    builder.addChunk('root.jsonl', assistantLine)
    const second = builder.build()
    expect(second.events.map((event) => event.kind)).toEqual(['user_message', 'assistant_message'])
    expect(firstChangedEvent(first.events, second.events)).toBe(1)
  })

  it('buffers an incomplete JSONL line until it is complete', () => {
    const builder = new TextLiveSessionBuilder()
    builder.init({ kind: 'text', source: 'claude', fileName: 'claude.jsonl', text: '' })

    const partial = claudeAssistantLine.slice(0, 25)
    builder.addChunk('claude.jsonl', partial)
    expect(builder.build().events).toEqual([])

    builder.addChunk('claude.jsonl', claudeAssistantLine.slice(25))
    expect(builder.build().events.map((event) => event.kind)).toEqual(['assistant_message'])
  })
})

function opencodeRaw(): OpencodeRawSession {
  return {
    schema: 'v2',
    session: {
      id: 's1',
      project_id: 'p1',
      title: 'Live',
      directory: 'C:/work',
      time_created: 1,
      time_updated: 5,
    },
    messages: [
      { id: 'u1', type: 'user', time_created: 2, data: { text: 'hello', time: { created: 2 } } },
      {
        id: 'a1',
        type: 'assistant',
        time_created: 3,
        data: { snapshot: { start: 'tree-a', end: 'tree-b', files: ['src/a.ts'] } },
      },
    ],
    parts: [{ id: 'p1', message_id: 'a1', time_created: 3, data: { type: 'text', text: 'one' } }],
  }
}

describe('OpencodeLiveSessionBuilder', () => {
  it('upserts messages and parts, then rebuilds the session', () => {
    const builder = new OpencodeLiveSessionBuilder()
    builder.init({ kind: 'opencode', raw: opencodeRaw(), deltas: [] })
    const first = builder.build()
    expect(first.events.map((event) => event.id)).toEqual(['u1', 'p1'])

    builder.apply(
      {
        schema: 'v2',
        full: false,
        session: { ...opencodeRaw().session, time_updated: 9 },
        messages: [
          { id: 'u2', type: 'user', time_created: 6, data: { text: 'next', time: { created: 6 } } },
        ],
        parts: [
          { id: 'p1', message_id: 'a1', time_created: 3, data: { type: 'text', text: 'edited' } },
          { id: 'p2', message_id: 'u2', time_created: 6, data: { type: 'text', text: 'next' } },
        ],
      },
      [],
      undefined,
    )

    const second = builder.build()
    const assistant = second.events.find((event) => event.id === 'p1')
    expect(assistant?.kind === 'assistant_message' ? assistant.text : null).toBe('edited')
    expect(second.events.map((event) => event.id)).toEqual(['u1', 'p1', 'u2'])
    expect(firstChangedEvent(first.events, second.events)).toBe(1)
  })

  it('replaces accumulated rows on a full delta', () => {
    const builder = new OpencodeLiveSessionBuilder()
    builder.init({ kind: 'opencode', raw: opencodeRaw(), deltas: [] })
    builder.build()

    const raw = opencodeRaw()
    builder.apply(
      {
        schema: 'v2',
        full: true,
        session: raw.session,
        messages: [raw.messages[0]],
        parts: [],
        locations: [],
      },
      [],
      undefined,
    )

    expect(builder.build().events.map((event) => event.id)).toEqual(['u1'])
  })
})

describe('firstChangedDeltaIndex', () => {
  it('finds the first event whose filesystem delta changed', () => {
    const events = [
      { kind: 'tool' as const, id: 'a', ts: 1, callId: 'a', tool: { name: 'other' as const, rawTool: 'x', raw: null }, status: 'completed' as const },
      { kind: 'tool' as const, id: 'b', ts: 2, callId: 'b', tool: { name: 'other' as const, rawTool: 'y', raw: null }, status: 'completed' as const },
    ]
    const previous = [{ eventId: 'a', files: [] }]
    const next = [
      { eventId: 'a', files: [{ path: 'a', kind: 'modify' as const, before: '', after: 'x' }] },
      { eventId: 'b', files: [{ path: 'b', kind: 'create' as const, before: null, after: 'y' }] },
    ]
    expect(firstChangedDeltaIndex(previous, next, events)).toBe(0)
  })
})

describe('live handler', () => {
  it('applies text updates and returns no update when nothing changed', () => {
    const handler = createLiveHandler()
    handler.init({
      kind: 'text',
      source: 'codex',
      fileName: 'root.jsonl',
      text: `${rootLine}${userLine}`,
    })

    const update = handler.poll({
      kind: 'text',
      source: 'codex',
      full: false,
      files: [{ fileName: 'root.jsonl', text: assistantLine }],
    })
    expect(update).not.toBeNull()
    expect(update?.changedFrom).toBe(1)
    expect(update?.steps).toHaveLength(2)
    expect(update?.diagnostics.changedEvents).toBe(1)

    const repeat = handler.poll({ kind: 'text', source: 'codex', full: false, files: [] })
    expect(repeat).toBeNull()
  })

  it('applies an opencode delta as a single update', () => {
    const handler = createLiveHandler()
    const request: PrepareRequest = { kind: 'opencode', raw: opencodeRaw(), deltas: [] }
    handler.init(request)

    const update = handler.poll({
      kind: 'opencode',
      full: false,
      delta: {
        schema: 'v2',
        full: false,
        session: { ...opencodeRaw().session, time_updated: 9 },
        messages: [
          { id: 'u2', type: 'user', time_created: 6, data: { text: 'next', time: { created: 6 } } },
        ],
        parts: [],
      },
      deltas: [],
    })

    expect(update?.changedFrom).toBe(2)
    expect(update?.session.updatedAt).toBe(9)
    expect(update?.steps.map((step) => step.event.id)).toEqual(['u1', 'p1', 'u2'])
  })
})