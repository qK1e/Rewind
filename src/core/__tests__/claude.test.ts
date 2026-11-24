import { describe, expect, it } from 'vitest'
import { parseClaudeTranscript } from '../adapters/claude'

const transcript = [
  JSON.stringify({
    type: 'user',
    sessionId: 'claude-1',
    cwd: 'C:/work/app',
    uuid: 'u1',
    timestamp: '2026-11-24T09:00:00.000Z',
    message: { role: 'user', content: 'add a counter' },
  }),
  JSON.stringify({
    type: 'assistant',
    uuid: 'a1',
    timestamp: '2026-11-24T09:00:02.000Z',
    message: {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Writing the component.' },
        {
          type: 'tool_use',
          id: 'tool-1',
          name: 'Write',
          input: { file_path: 'src/Counter.tsx', content: 'export const Counter = () => null' },
        },
      ],
    },
  }),
  JSON.stringify({
    type: 'user',
    uuid: 'u2',
    timestamp: '2026-11-24T09:00:03.000Z',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'File created' }],
    },
  }),
].join('\n')

describe('parseClaudeTranscript', () => {
  it('normalizes text, tool_use and tool_result blocks', () => {
    const session = parseClaudeTranscript(transcript)
    expect(session.id).toBe('claude-1')
    expect(session.directory).toBe('C:/work/app')
    expect(session.events.map((event) => event.kind)).toEqual([
      'user_message',
      'assistant_message',
      'tool',
    ])

    const tool = session.events[2]
    expect(tool.kind).toBe('tool')
    if (tool.kind === 'tool') {
      expect(tool.tool).toMatchObject({ name: 'write_file', path: 'src/Counter.tsx' })
      expect(tool.output).toBe('File created')
      expect(tool.status).toBe('completed')
    }
  })

  it('does not emit an event for tool_result on its own', () => {
    const session = parseClaudeTranscript(transcript)
    expect(session.events.filter((event) => event.kind === 'user_message')).toHaveLength(1)
  })
})
