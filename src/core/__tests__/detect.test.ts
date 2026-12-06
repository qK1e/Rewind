import { describe, expect, it } from 'vitest'
import {
  detectSessionFormat,
  isSupportedSessionFile,
  SessionFileError,
  sessionFileExtension,
} from '../adapters/detect'

function jsonl(records: unknown[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n')
}

const codexText = jsonl([
  {
    timestamp: '2026-01-01T00:00:00.000Z',
    type: 'session_meta',
    payload: { id: 'codex-1', cwd: 'C:\\work\\demo' },
  },
  {
    timestamp: '2026-01-01T00:00:01.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: 'Codex dropped' }],
    },
  },
])

const claudeText = jsonl([
  {
    type: 'user',
    uuid: 'u-1',
    parentUuid: null,
    sessionId: 'claude-1',
    message: { role: 'user', content: [{ type: 'text', text: 'Claude dropped' }] },
  },
])

const genericText = JSON.stringify({
  version: 1,
  id: 'imported',
  source: 'generic',
  title: 'Imported session',
  events: [{ kind: 'user_message', id: 'e1', ts: 1, text: 'hello' }],
})

describe('detectSessionFormat', () => {
  it('recognizes a Codex rollout by record structure, not only by name', () => {
    expect(detectSessionFormat('session.jsonl', codexText)).toBe('codex')
  })

  it('recognizes a Claude Code transcript without a rollout file name', () => {
    expect(detectSessionFormat('transcript.ndjson', claudeText)).toBe('claude')
  })

  it('recognizes a session.v1 JSON document', () => {
    expect(detectSessionFormat('session.json', genericText)).toBe('generic')
  })

  it('prefers a generic document over line signatures when the whole file is JSON', () => {
    const document = JSON.stringify({ events: [], source: 'codex' })
    expect(detectSessionFormat('export.json', document)).toBe('generic')
  })

  it('rejects unsupported extensions', () => {
    expect(() => detectSessionFormat('session.txt', codexText)).toThrowError(
      /только \.json, \.jsonl и \.ndjson/,
    )
  })

  it('rejects an empty or fully damaged JSONL file', () => {
    expect(() => detectSessionFormat('broken.jsonl', 'not json\n{')).toThrowError(
      SessionFileError,
    )
    expect(() => detectSessionFormat('empty.jsonl', '   ')).toThrowError(SessionFileError)
  })

  it('rejects JSON without session events or known signatures', () => {
    expect(() =>
      detectSessionFormat('package.json', JSON.stringify({ name: 'rewind' })),
    ).toThrowError(/формат не распознан/)
  })

  it('tolerates damaged lines if at least one Codex record remains', () => {
    expect(detectSessionFormat('rollout-1.jsonl', `${codexText}\n{"broken"`)).toBe('codex')
  })
})

describe('sessionfile helpers', () => {
  it('extracts extensions case-insensitively and accepts session files', () => {
    expect(sessionFileExtension('C:\\logs\\ROLLOUT-1.JSONL')).toBe('jsonl')
    expect(isSupportedSessionFile('session.JSON')).toBe(true)
    expect(isSupportedSessionFile('session.txt')).toBe(false)
    expect(isSupportedSessionFile('session')).toBe(false)
  })
})
