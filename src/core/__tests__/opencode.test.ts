import { describe, expect, it } from 'vitest'
import { parseOpencodeSession, type OpencodeRawSession } from '../adapters/opencode'

function raw(): OpencodeRawSession {
  return {
    session: {
      id: 'session-1',
      title: 'Demo',
      directory: 'C:/work/project',
      time_created: 1,
      time_updated: 10,
    },
    messages: [
      { id: 'm1', time_created: 1, data: { role: 'user' } },
      { id: 'm2', time_created: 2, data: { role: 'assistant' } },
    ],
    parts: [
      { id: 'p1', message_id: 'm1', time_created: 1.5, data: { type: 'text', text: 'hi' } },
      { id: 'p2', message_id: 'm2', time_created: 2.5, data: { type: 'reasoning', text: 'think' } },
      {
        id: 'p3',
        message_id: 'm2',
        time_created: 3,
        data: {
          type: 'tool',
          tool: 'write',
          callID: 'call-1',
          state: {
            status: 'completed',
            input: { filePath: 'src/a.ts', content: 'export const a = 1' },
            output: 'File written',
            time: { start: 3, end: 8 },
          },
        },
      },
      {
        id: 'p4',
        message_id: 'm2',
        time_created: 4,
        data: {
          type: 'tool',
          tool: 'bash',
          callID: 'call-2',
          state: {
            status: 'completed',
            input: { command: 'npm test' },
            output: 'passed',
            metadata: { exit: 0 },
            time: { start: 9, end: 12 },
          },
        },
      },
      { id: 'p5', message_id: 'm2', time_created: 5, data: { type: 'step-start' } },
    ],
  }
}

describe('parseOpencodeSession', () => {
  it('maps messages, reasoning and tools into normalized events', () => {
    const session = parseOpencodeSession(raw())
    expect(session.source).toBe('opencode')
    expect(session.title).toBe('Demo')
    expect(session.events.map((event) => event.kind)).toEqual([
      'user_message',
      'reasoning',
      'tool',
      'tool',
    ])

    const write = session.events[2]
    expect(write.kind).toBe('tool')
    if (write.kind === 'tool') {
      expect(write.tool).toMatchObject({ name: 'write_file', path: 'src/a.ts' })
      expect(write.status).toBe('completed')
      expect(write.durationMs).toBe(5)
    }

    const bash = session.events[3]
    expect(bash.kind).toBe('tool')
    if (bash.kind === 'tool') {
      expect(bash.tool).toMatchObject({ name: 'bash', command: 'npm test' })
      expect(bash.output).toBe('passed')
    }
  })
})
