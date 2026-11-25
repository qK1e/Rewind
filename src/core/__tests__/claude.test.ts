import { describe, expect, it } from 'vitest'
import {
  buildClaudeSession,
  collectClaudeToolResults,
  parseClaudeRecords,
  parseClaudeTranscript,
} from '../adapters/claude'
import { claudeReadResult, claudeToolResult, claudeToolUse } from './fixtures/claude'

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

function build(records: unknown[]) {
  return buildClaudeSession(records)
}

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
      expect(tool.tool).toMatchObject({
        name: 'write_file',
        path: 'C:/work/app/src/Counter.tsx',
      })
      expect(tool.output).toBe('File created')
      expect(tool.status).toBe('completed')
    }
  })

  it('does not emit an event for tool_result on its own', () => {
    const session = parseClaudeTranscript(transcript)
    expect(session.events.filter((event) => event.kind === 'user_message')).toHaveLength(1)
  })

  it('skips malformed lines and keeps the rest', () => {
    const text = ['not json', ...transcript.split('\n')].join('\n')
    expect(parseClaudeRecords(text)).toHaveLength(3)
  })
})

describe('collectClaudeToolResults', () => {
  it('maps a single successful result to its call', () => {
    const result = { type: 'text', file: { content: 'x' } }
    const records = [
      claudeToolUse('call-1', 'Read', { file_path: 'a.ts' }),
      claudeToolResult('call-1', result),
    ]
    expect(collectClaudeToolResults(records).get('call-1')).toEqual(result)
  })

  it('ignores records with several tool results', () => {
    const records = [
      claudeToolUse('call-1', 'Read', { file_path: 'a.ts' }),
      claudeToolResult('call-1', { file: { content: 'x' } }, { extraResults: 1 }),
    ]
    expect(collectClaudeToolResults(records).size).toBe(0)
  })

  it('ignores failed, missing and string results', () => {
    const failed = [
      claudeToolUse('call-1', 'Read', {}),
      claudeToolResult('call-1', { file: {} }, { isError: true }),
    ]
    expect(collectClaudeToolResults(failed).size).toBe(0)

    const legacy = [claudeToolUse('call-2', 'Read', {}), claudeToolResult('call-2', 'legacy text')]
    expect(collectClaudeToolResults(legacy).size).toBe(0)

    const missing = [claudeToolUse('call-3', 'Read', {}), claudeToolResult('call-3', undefined)]
    expect(collectClaudeToolResults(missing).size).toBe(0)
  })
})

describe('read seeding', () => {
  function readSession(result: unknown) {
    return build([
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', result),
    ])
  }

  function readTool(session: ReturnType<typeof build>) {
    const event = session.events.find((item) => item.kind === 'tool')
    return event?.kind === 'tool' && event.tool.name === 'read_file' ? event.tool : null
  }

  it('seeds a complete read', () => {
    expect(readTool(readSession(claudeReadResult('one\ntwo\n')))?.content).toBe('one\ntwo\n')
  })

  it('does not seed a partial read', () => {
    const tool = readTool(
      readSession(claudeReadResult('two\n', { startLine: 2, numLines: 1, totalLines: 2 })),
    )
    expect(tool?.content).toBeUndefined()
  })

  it('does not seed a token-capped read', () => {
    expect(readTool(readSession(claudeReadResult('one\n', { truncatedByTokenCap: true })))?.content)
      .toBeUndefined()
  })

  it('does not seed an errored read', () => {
    const session = build([
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', claudeReadResult('one\n'), { isError: true }),
    ])
    expect(readTool(session)?.content).toBeUndefined()
  })
})
