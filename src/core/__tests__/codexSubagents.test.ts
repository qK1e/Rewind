import { describe, expect, it } from 'vitest'
import { buildCodexSession } from '../adapters/codex'
import { buildCodexDeltas } from '../adapters/codexPatches'
import { mergeCodexSessions } from '../adapters/codexSubagents'

function record(timestamp: string, type: string, payload: unknown) {
  return { timestamp, type, payload }
}

function sessionMeta(id: string, parent?: string) {
  return record('2026-11-25T08:10:00.000Z', 'session_meta', {
    id,
    session_id: id,
    cwd: '/home/user/project',
    timestamp: '2026-11-25T08:10:00.000Z',
    thread_source: parent ? 'subagent' : 'user',
    ...(parent
      ? {
          source: {
            subagent: {
              thread_spawn: {
                parent_thread_id: parent,
                depth: 1,
                agent_path: '/root/writer',
                agent_nickname: 'Mencius',
                agent_role: 'code_writer',
              },
            },
          },
        }
      : { source: 'vscode' }),
  })
}

function message(timestamp: string, role: string, text: string) {
  return record(timestamp, 'response_item', {
    type: 'message',
    role,
    content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }],
  })
}

function itemCompleted(timestamp: string, item: unknown) {
  return record(timestamp, 'event_msg', {
    type: 'item_completed',
    item,
  })
}

function commandExecution(timestamp: string, id: string, command: string[]) {
  return itemCompleted(timestamp, {
    type: 'CommandExecution',
    id,
    command,
    cwd: 'file:///home/user/project',
    status: 'completed',
    aggregated_output: 'src/a.ts:1:TODO',
    exit_code: 0,
    duration: { secs: 0, nanos: 120_000_000 },
  })
}

function fileChange(
  timestamp: string,
  id: string,
  path: string,
  type: string,
  diff: string,
) {
  return itemCompleted(timestamp, {
    type: 'FileChange',
    id,
    changes: { [path]: { type, unified_diff: diff, move_path: null } },
    status: 'completed',
    stdout: `Success. Updated the following files:\nM ${path}\n`,
    stderr: '',
  })
}

describe('codex 0.17x format', () => {
  const records = [
    sessionMeta('child-1', 'root-1'),
    record('2026-11-25T08:10:01.000Z', 'response_item', {
      type: 'function_call',
      name: 'spawn_agent',
      call_id: 'call-spawn',
      arguments: '{"task_name":"writer","agent_type":"code_writer"}',
    }),
    itemCompleted('2026-11-25T08:10:01.100Z', {
      type: 'SubAgentActivity',
      kind: 'started',
      id: 'call-spawn',
      agent_thread_id: 'child-1',
      agent_path: '/root/writer',
    }),
    record('2026-11-25T08:10:02.000Z', 'response_item', {
      type: 'custom_tool_call',
      name: 'exec',
      call_id: 'call-exec',
      input: 'text(await tools.apply_patch("*** Begin Patch..."))',
    }),
    commandExecution('2026-11-25T08:10:03.000Z', 'exec-1', [
      '/bin/bash',
      '-lc',
      'rg TODO src',
    ]),
    fileChange(
      '2026-11-25T08:10:04.000Z',
      'exec-2',
      '/home/user/project/src/new.ts',
      'add',
      '@@ -0,0 +1,2 @@\n+one\n+two',
    ),
    fileChange(
      '2026-11-25T08:10:05.000Z',
      'exec-3',
      '/home/user/project/src/new.ts',
      'update',
      '@@ -1,2 +1,2 @@\n one\n-two\n+three',
    ),
    record('2026-11-25T08:10:06.000Z', 'response_item', {
      type: 'function_call_output',
      call_id: 'call-list',
      output: JSON.stringify({
        agents: [
          {
            agent_name: '/root/writer',
            agent_status: { completed: 'Проверил и всё сделал.' },
          },
        ],
      }),
    }),
    itemCompleted('2026-11-25T08:10:07.000Z', {
      type: 'SubAgentActivity',
      kind: 'completed',
      id: 'subagent-completed-1',
      agent_thread_id: 'child-1',
      agent_path: '/root/writer',
    }),
  ]

  const session = buildCodexSession(records)

  it('reads subagent metadata from session_meta.source', () => {
    expect(session.threadId).toBe('child-1')
    expect(session.threadSource).toBe('subagent')
    expect(session.agent).toMatchObject({
      threadId: 'child-1',
      parentThreadId: 'root-1',
      path: '/root/writer',
      nickname: 'Mencius',
      role: 'code_writer',
    })
  })

  it('maps CommandExecution and skips the wrapping exec call', () => {
    const tools = session.events.filter((event) => event.kind === 'tool')
    expect(tools.map((event) => (event.kind === 'tool' ? event.tool.name : ''))).toEqual([
      'other',
      'bash',
      'other',
      'other',
      'other',
    ])
    expect(tools[0].kind === 'tool' && tools[0].tool).toMatchObject({
      name: 'other',
      rawTool: 'spawn_agent',
    })
    expect(tools[1].kind === 'tool' && tools[1].tool).toMatchObject({
      name: 'bash',
      command: 'rg TODO src',
      workdir: '/home/user/project',
    })
    expect(tools[1].kind === 'tool' && tools[1].output).toBe('src/a.ts:1:TODO')
    expect(tools[1].kind === 'tool' && tools[1].durationMs).toBe(120)
    expect(session.events.some((event) => event.kind === 'tool' && event.callId === 'call-exec')).toBe(
      false,
    )
  })

  it('maps FileChange to patch events and rebuilds file deltas', () => {
    const patches = session.events.filter(
      (event) =>
        event.kind === 'tool' &&
        event.tool.name === 'other' &&
        event.tool.rawTool === 'apply_patch',
    )
    expect(patches).toHaveLength(2)
    if (patches[0].kind === 'tool') {
      expect(patches[0].patchChanges).toEqual([
        {
          path: '/home/user/project/src/new.ts',
          diff: '@@ -0,0 +1,2 @@\n+one\n+two',
          kind: 'create',
          movePath: undefined,
        },
      ])
    }

    const deltas = buildCodexDeltas(session, records)
    expect(deltas).toHaveLength(2)
    expect(deltas[0].files).toEqual([
      {
        path: '/home/user/project/src/new.ts',
        kind: 'create',
        before: null,
        after: 'one\ntwo\n',
      },
    ])
    expect(deltas[1].files).toEqual([
      {
        path: '/home/user/project/src/new.ts',
        kind: 'modify',
        before: 'one\ntwo\n',
        after: 'one\nthree\n',
      },
    ])
  })

  it('shows the subagent completion summary', () => {
    const completed = session.events.find(
      (event) =>
        event.kind === 'tool' &&
        event.tool.name === 'other' &&
        event.tool.rawTool === 'subagent_completed',
    )
    expect(completed?.kind === 'tool' && completed.output).toBe('Проверил и всё сделал.')
    expect(completed?.agent?.path).toBe('/root/writer')
  })
})

describe('mergeCodexSessions', () => {
  const root = buildCodexSession([
    sessionMeta('root-1'),
    message('2026-11-25T08:10:01.000Z', 'user', 'Сделай задачу'),
    message('2026-11-25T08:10:10.000Z', 'assistant', 'Готово'),
  ])
  const child = buildCodexSession([
    sessionMeta('child-1', 'root-1'),
    record('2026-11-25T08:10:03.000Z', 'response_item', {
      type: 'reasoning',
      summary: [{ type: 'summary_text', text: 'Смотрю файл' }],
    }),
    fileChange(
      '2026-11-25T08:10:04.000Z',
      'exec-2',
      '/home/user/project/src/new.ts',
      'add',
      '@@ -0,0 +1 @@\n+one',
    ),
  ])
  child.fsDeltas = buildCodexDeltas(child, [
    sessionMeta('child-1', 'root-1'),
    fileChange(
      '2026-11-25T08:10:04.000Z',
      'exec-2',
      '/home/user/project/src/new.ts',
      'add',
      '@@ -0,0 +1 @@\n+one',
    ),
  ])

  it('orders child events by time and tags them with the agent', () => {
    const merged = mergeCodexSessions(root, [child])
    expect(merged.events.map((event) => event.kind)).toEqual([
      'user_message',
      'reasoning',
      'tool',
      'assistant_message',
    ])
    const reasoning = merged.events[1]
    expect(reasoning.agent).toMatchObject({ path: '/root/writer' })
    expect(reasoning.id.startsWith('child-1:')).toBe(true)
    expect(merged.events[2].agent?.path).toBe('/root/writer')
  })

  it('remaps delta event ids to the namespaced events', () => {
    const merged = mergeCodexSessions(root, [child])
    expect(merged.fsDeltas).toHaveLength(1)
    expect(merged.fsDeltas?.[0].eventId).toBe(merged.events[2].id)
  })
})
