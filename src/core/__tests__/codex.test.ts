import { describe, expect, it } from 'vitest'
import { buildCodexSession, parseCodexTranscript, patchChanges } from '../adapters/codex'

const userRecord = (text: string) => ({
  timestamp: '2026-07-08T09:16:32.561Z',
  type: 'response_item',
  payload: {
    type: 'message',
    role: 'user',
    content: [{ type: 'input_text', text }],
  },
})

const records = [
  {
    timestamp: '2026-07-08T09:16:32.535Z',
    type: 'session_meta',
    payload: {
      session_id: '019f4103',
      id: '019f4103',
      timestamp: '2026-07-08T09:16:25.944Z',
      cwd: 'C:\\work\\demo',
    },
  },
  {
    timestamp: '2026-07-08T09:16:32.547Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'developer',
      content: [{ type: 'input_text', text: '<permissions instructions>\nsandbox' }],
    },
  },
  userRecord('# AGENTS.md instructions for C:\\work\\demo\n<INSTRUCTIONS>'),
  userRecord('Fix the login bug\nand add a test'),
  {
    timestamp: '2026-07-08T09:16:32.561Z',
    type: 'event_msg',
    payload: { type: 'user_message', message: 'Fix the login bug\nand add a test' },
  },
  {
    timestamp: '2026-07-08T09:16:33.000Z',
    type: 'response_item',
    payload: {
      type: 'reasoning',
      summary: [{ type: 'summary_text', text: '**Looking at the auth code**' }],
      content: null,
    },
  },
  {
    timestamp: '2026-07-08T09:16:33.100Z',
    type: 'event_msg',
    payload: { type: 'agent_reasoning', text: '**Looking at the auth code**' },
  },
  {
    timestamp: '2026-07-08T09:16:35.489Z',
    type: 'response_item',
    payload: {
      type: 'function_call',
      name: 'shell_command',
      arguments: JSON.stringify({ command: 'Get-Content src/auth.ts', workdir: 'C:\\work\\demo' }),
      call_id: 'call_1',
    },
  },
  {
    timestamp: '2026-07-08T09:16:36.477Z',
    type: 'response_item',
    payload: {
      type: 'function_call_output',
      call_id: 'call_1',
      output: 'Exit code: 0\nWall time: 0.2 seconds\nOutput:\nexport const auth = true',
    },
  },
  {
    timestamp: '2026-07-08T09:16:55.613Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Готово, добавил проверку.' }],
    },
  },
  {
    timestamp: '2026-07-08T09:16:55.613Z',
    type: 'event_msg',
    payload: { type: 'agent_message', message: 'Готово, добавил проверку.' },
  },
  {
    timestamp: '2026-07-08T09:17:31.597Z',
    type: 'response_item',
    payload: {
      type: 'custom_tool_call',
      name: 'apply_patch',
      call_id: 'call_2',
      input: '*** Begin Patch\n*** Add File: src/auth.test.ts\n+test\n*** End Patch',
    },
  },
  {
    timestamp: '2026-07-08T09:17:32.445Z',
    type: 'event_msg',
    payload: {
      type: 'patch_apply_end',
      call_id: 'call_2',
      success: true,
      stdout: 'Success. Updated the following files:\nA src/auth.test.ts',
      changes: {
        'C:\\work\\demo\\src\\auth.test.ts': {
          type: 'add',
          unified_diff: '@@ -0,0 +1 @@\n+test',
        },
      },
    },
  },
  {
    timestamp: '2026-07-08T09:17:32.634Z',
    type: 'response_item',
    payload: {
      type: 'custom_tool_call_output',
      call_id: 'call_2',
      output: 'Success. Updated the following files:',
    },
  },
]

describe('parseCodexTranscript', () => {
  const session = parseCodexTranscript(records.map((record) => JSON.stringify(record)).join('\n'))

  it('reads session metadata', () => {
    expect(session.id).toBe('019f4103')
    expect(session.source).toBe('codex')
    expect(session.directory).toBe('C:\\work\\demo')
    expect(session.title).toBe('Fix the login bug')
    expect(session.createdAt).toBe(Date.parse('2026-07-08T09:16:25.944Z'))
  })

  it('normalizes messages, reasoning and tools', () => {
    expect(session.events.map((event) => event.kind)).toEqual([
      'user_message',
      'reasoning',
      'tool',
      'assistant_message',
      'tool',
    ])

    const bash = session.events[2]
    expect(bash.kind).toBe('tool')
    if (bash.kind === 'tool') {
      expect(bash.tool).toMatchObject({
        name: 'bash',
        command: 'Get-Content src/auth.ts',
        workdir: 'C:\\work\\demo',
      })
      expect(bash.output).toContain('export const auth = true')
      expect(bash.status).toBe('completed')
    }
  })

  it('does not duplicate messages and reasoning from event_msg', () => {
    expect(session.events.filter((event) => event.kind === 'user_message')).toHaveLength(1)
    expect(session.events.filter((event) => event.kind === 'assistant_message')).toHaveLength(1)
    expect(session.events.filter((event) => event.kind === 'reasoning')).toHaveLength(1)
  })

  it('attaches the patch diff from patch_apply_end', () => {
    const patch = session.events[4]
    expect(patch.kind).toBe('tool')
    if (patch.kind === 'tool') {
      expect(patch.tool).toMatchObject({ name: 'other', rawTool: 'apply_patch' })
      expect(patch.status).toBe('completed')
      expect(patch.patch).toContain('+test')
      expect(patch.patchChanges).toEqual([
        { path: 'C:/work/demo/src/auth.test.ts', diff: '@@ -0,0 +1 @@\n+test' },
      ])
    }
  })

  it('skips reasoning without readable text', () => {
    const encrypted = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:33.000Z',
        type: 'response_item',
        payload: { type: 'reasoning', summary: [], content: null, encrypted_content: 'abc' },
      },
    ])
    expect(encrypted.events).toHaveLength(0)
  })

  it('marks failed commands and patches as errors', () => {
    const failed = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:35.489Z',
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'shell_command',
          arguments: JSON.stringify({ command: 'false' }),
          call_id: 'call_1',
        },
      },
      {
        timestamp: '2026-07-08T09:16:36.477Z',
        type: 'response_item',
        payload: {
          type: 'function_call_output',
          call_id: 'call_1',
          output: 'Exit code: 1\nOutput:',
        },
      },
      {
        timestamp: '2026-07-08T09:16:37.000Z',
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'apply_patch',
          call_id: 'call_2',
          input: '*** Begin Patch\n*** Update File: a.ts\n@@\n-x\n+y\n*** End Patch',
        },
      },
      {
        timestamp: '2026-07-08T09:16:38.000Z',
        type: 'event_msg',
        payload: {
          type: 'patch_apply_end',
          call_id: 'call_2',
          success: false,
          stderr: 'apply_patch verification failed',
          changes: {},
        },
      },
    ])

    const [bash, patch] = failed.events
    expect(bash.kind === 'tool' ? bash.status : null).toBe('error')
    expect(patch.kind === 'tool' ? patch.status : null).toBe('error')
  })
})

describe('patchChanges', () => {
  it('collects unified diffs per file in order', () => {
    const changes = patchChanges({
      changes: {
        'C:\\work\\a.ts': { type: 'update', unified_diff: '@@ -1 +1 @@\n-a\n+b' },
        'C:\\work\\b.ts': { type: 'add', unified_diff: '@@ -0,0 +1 @@\n+c' },
      },
    })
    expect(changes.map((change) => change.path)).toEqual(['C:\\work\\a.ts', 'C:\\work\\b.ts'])
    expect(changes[1].diff).toContain('+c')
  })

  it('keeps content of an add without unified diff', () => {
    const changes = patchChanges({
      changes: {
        'C:\\work\\a.ts': { type: 'add', content: 'export const a = 1\n' },
        'C:\\work\\b.ts': { type: 'add' },
      },
    })
    expect(changes).toEqual([
      { path: 'C:\\work\\a.ts', diff: '', content: 'export const a = 1\n' },
    ])
  })
})

describe('FileChange content', () => {
  it('passes content into the event patch changes', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:17:00.000Z',
        type: 'session_meta',
        payload: { id: 'codex-file', cwd: 'C:\\work\\demo' },
      },
      {
        timestamp: '2026-07-08T09:17:01.000Z',
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: {
            id: 'call_file',
            type: 'FileChange',
            status: 'completed',
            changes: {
              'src/a.ts': { type: 'add', content: 'export const a = 1\n' },
            },
          },
        },
      },
    ])

    const event = session.events[0]
    expect(event.kind).toBe('tool')
    if (event.kind === 'tool') {
      expect(event.patchChanges).toEqual([
        {
          path: 'src/a.ts',
          diff: '',
          kind: 'create',
          movePath: undefined,
          content: 'export const a = 1\n',
        },
      ])
    }
  })
})

describe('session model', () => {
  it('reads the model from the last turn_context and the provider from session_meta', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:25.944Z',
        type: 'session_meta',
        payload: {
          id: 'codex-model',
          cwd: 'C:\\work\\demo',
          model_provider: 'openai',
        },
      },
      {
        timestamp: '2026-07-08T09:16:30.000Z',
        type: 'turn_context',
        payload: { turn_id: 't1', model: 'gpt-6.2-sol' },
      },
      {
        timestamp: '2026-07-08T09:16:40.000Z',
        type: 'turn_context',
        payload: { turn_id: 't2', model: 'gpt-6.2-luna' },
      },
    ])

    expect(session.model).toEqual({ id: 'gpt-6.2-luna', provider: 'openai' })
    expect(session.models).toEqual([
      { id: 'gpt-6.2-sol', provider: 'openai' },
      { id: 'gpt-6.2-luna', provider: 'openai' },
    ])
    // Метка ставится на смену после исходной модели, со временем своего хода.
    expect(session.modelSwitches).toEqual([
      {
        ts: Date.parse('2026-07-08T09:16:40.000Z'),
        model: { id: 'gpt-6.2-luna', provider: 'openai' },
      },
    ])
  })

  it('keeps a single model without a switch list', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:25.944Z',
        type: 'session_meta',
        payload: { id: 'codex-single', cwd: 'C:\\work\\demo', model_provider: 'openai' },
      },
      {
        timestamp: '2026-07-08T09:16:30.000Z',
        type: 'turn_context',
        payload: { turn_id: 't1', model: 'gpt-6.2-sol' },
      },
    ])

    expect(session.model).toEqual({ id: 'gpt-6.2-sol', provider: 'openai' })
    expect(session.models).toBeUndefined()
    expect(session.modelSwitches).toBeUndefined()
  })

  it('leaves the model undefined when turn_context is absent', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:25.944Z',
        type: 'session_meta',
        payload: { id: 'codex-no-model', cwd: 'C:\\work\\demo' },
      },
    ])

    expect(session.model).toBeUndefined()
    expect(session.models).toBeUndefined()
    expect(session.modelSwitches).toBeUndefined()
  })
})

describe('session usage', () => {
  it('reads the total from token_count and sums task durations', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:25.944Z',
        type: 'session_meta',
        payload: { id: 'codex-usage', cwd: 'C:\\work\\demo' },
      },
      {
        timestamp: '2026-07-08T09:16:30.000Z',
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 100,
              cached_input_tokens: 40,
              output_tokens: 20,
              reasoning_output_tokens: 5,
              total_tokens: 125,
            },
            model_context_window: 200000,
          },
        },
      },
      {
        timestamp: '2026-07-08T09:16:40.000Z',
        type: 'event_msg',
        payload: { type: 'task_complete', duration_ms: 1200 },
      },
      {
        timestamp: '2026-07-08T09:16:50.000Z',
        type: 'event_msg',
        payload: { type: 'task_complete', duration_ms: 800 },
      },
    ])

    expect(session.usage).toEqual({
      inputTokens: 100,
      cacheReadTokens: 40,
      outputTokens: 20,
      reasoningTokens: 5,
    })
    expect(session.durationMs).toBe(2000)
  })

  it('leaves usage and duration undefined without token_count and task_complete', () => {
    const session = buildCodexSession([
      {
        timestamp: '2026-07-08T09:16:25.944Z',
        type: 'session_meta',
        payload: { id: 'codex-no-usage', cwd: 'C:\\work\\demo' },
      },
    ])

    expect(session.usage).toBeUndefined()
    expect(session.durationMs).toBeUndefined()
  })
})
