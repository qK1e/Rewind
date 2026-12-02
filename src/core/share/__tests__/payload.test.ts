import { describe, expect, it } from 'vitest'
import type { Session } from '../../model'
import {
  buildSharePayload,
  checkPayloadSize,
  payloadByteSize,
  serializeSession,
} from '../payload'

const ROOT = 'C:\\Users\\anna\\work\\shop'

function sampleSession(): Session {
  return {
    version: 1,
    id: `${ROOT}\\rollout-2026-11-30.jsonl`,
    source: 'codex',
    title: 'Cart checkout',
    directory: ROOT,
    createdAt: 1_000,
    updatedAt: 2_000,
    origin: { platform: 'windows' },
    threadId: 'thread-private',
    threadSource: 'rollout',
    agent: {
      threadId: 'agent-private',
      parentThreadId: 'agent-parent',
      path: 'C:\\Users\\anna\\agents\\sub',
      nickname: 'helper',
      role: 'worker',
    },
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_000, text: 'Исправь сумму' },
      {
        kind: 'tool',
        id: 'e2',
        ts: 2_000,
        callId: 'call-1',
        status: 'completed',
        agent: { threadId: 'agent-private', nickname: 'helper' },
        tool: { name: 'write_file', path: `${ROOT}\\src\\cart.ts`, content: 'export {}\n' },
        patch: `--- ${ROOT}\\src\\cart.ts\n+++ ${ROOT}\\src\\cart.ts\n`,
      },
    ],
    fsDeltas: [
      {
        eventId: 'e2',
        files: [{ path: `${ROOT}\\src\\cart.ts`, kind: 'modify', before: '', after: 'export {}\n' }],
      },
    ],
  }
}

describe('buildSharePayload', () => {
  it('сохраняет версию, события и дельты, удаляя служебные поля', () => {
    const payload = buildSharePayload(sampleSession())

    expect(payload.version).toBe(1)
    expect(payload.events).toHaveLength(2)
    expect(payload.fsDeltas).toHaveLength(1)
    expect(payload.origin).toBeUndefined()
    expect(payload.threadId).toBeUndefined()
    expect(payload.threadSource).toBeUndefined()
    expect(payload.agent).toBeUndefined()
    expect(payload.events[1]?.agent).toBeUndefined()
    expect(payload.directory).toBe('shop')
  })

  it('не мутирует сессию плеера', () => {
    const session = sampleSession()
    buildSharePayload(session)

    expect(session.directory).toBe(ROOT)
    expect(session.origin).toEqual({ platform: 'windows' })
    expect(session.agent?.threadId).toBe('agent-private')
  })

  it('повторная сборка даёт идентичный JSON', () => {
    const session = sampleSession()
    expect(JSON.stringify(buildSharePayload(session))).toBe(
      JSON.stringify(buildSharePayload(session)),
    )
    expect(serializeSession(session)).toBe(serializeSession(session))
  })
})

describe('payloadByteSize', () => {
  it('считает байты UTF-8, а не символы', () => {
    expect(payloadByteSize('abc')).toBe(3)
    expect(payloadByteSize('привет')).toBe(12)
    expect(payloadByteSize('😀')).toBe(4)
  })

  it('считает размер объекта как его JSON-представления', () => {
    const payload = buildSharePayload(sampleSession())
    expect(payloadByteSize(payload)).toBe(payloadByteSize(JSON.stringify(payload)))
  })
})

describe('checkPayloadSize', () => {
  it('разрешает payload на границе лимита', () => {
    const text = 'привет'
    const bytes = payloadByteSize(text)
    expect(checkPayloadSize(text, bytes)).toEqual({ ok: true, bytes, limitBytes: bytes })
  })

  it('запрещает payload на байт больше лимита', () => {
    const text = 'привет'
    const bytes = payloadByteSize(text)
    expect(checkPayloadSize(text, bytes - 1)).toEqual({
      ok: false,
      bytes,
      limitBytes: bytes - 1,
    })
  })
})
