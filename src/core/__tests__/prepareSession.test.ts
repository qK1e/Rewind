import { describe, expect, it } from 'vitest'
import type { OpencodeRawSession } from '../adapters/opencode'
import type { PrepareRequest } from '../pipeline/protocol'
import { prepareSession } from '../pipeline/prepareSession'
import { claudeReadResult, claudeToolResult, claudeToolUse, claudeUser } from './fixtures/claude'

function codexText(): string {
  return [
    {
      timestamp: '2026-07-08T09:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'codex-1', cwd: 'C:\\work\\demo' },
    },
    {
      timestamp: '2026-07-08T09:00:01.000Z',
      type: 'response_item',
      payload: {
        type: 'custom_tool_call',
        name: 'apply_patch',
        call_id: 'call_1',
        input: '*** Begin Patch\n*** Add File: src/b.ts\n+one\n*** End Patch',
      },
    },
    {
      timestamp: '2026-07-08T09:00:02.000Z',
      type: 'event_msg',
      payload: {
        type: 'patch_apply_end',
        call_id: 'call_1',
        success: true,
        changes: {
          'C:\\work\\demo\\src\\b.ts': { type: 'add', unified_diff: '@@ -0,0 +1 @@\n+one' },
        },
      },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
}

function claudeText(): string {
  return [
    claudeUser('read and edit'),
    claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
    claudeToolResult('read-1', claudeReadResult('one\n')),
    claudeToolUse('edit-1', 'Edit', {
      file_path: 'src/a.ts',
      old_string: 'one',
      new_string: 'two',
    }),
    claudeToolResult('edit-1', undefined),
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
}

function opencodeRaw(): OpencodeRawSession {
  return {
    session: {
      id: 'session-3',
      project_id: 'project-1',
      title: 'Snapshots',
      directory: 'C:/work/project',
      time_created: 1,
      time_updated: 5,
    },
    messages: [{ id: 'm1', time_created: 1, data: { role: 'assistant' } }],
    parts: [
      { id: 'p1', message_id: 'm1', time_created: 2, data: { type: 'tool', tool: 'edit', callID: 'c1', state: { status: 'completed', input: { filePath: 'src/a.ts', oldString: 'one', newString: 'two' }, time: { start: 2, end: 3 } } } },
    ],
  }
}

describe('prepareSession', () => {
  it('builds a Codex session with reconstructed files', () => {
    const request: PrepareRequest = {
      kind: 'text',
      source: 'codex',
      fileName: 'C:\\work\\rollout-1.jsonl',
      text: codexText(),
    }

    const prepared = prepareSession(request)

    expect(prepared.session.source).toBe('codex')
    expect(prepared.session.origin).toEqual({ platform: 'windows' })
    expect(prepared.session.events).toHaveLength(1)
    expect(prepared.session.fsDeltas).toHaveLength(1)
    expect(prepared.replay.steps).toHaveLength(1)
    expect(prepared.replay.finalFiles.get('C:/work/demo/src/b.ts')).toBe('one\n')
  })

  it('builds a Claude Code session with reconstructed files', () => {
    const request: PrepareRequest = {
      kind: 'text',
      source: 'claude',
      fileName: 'C:\\logs\\claude.jsonl',
      text: claudeText(),
    }

    const prepared = prepareSession(request)

    expect(prepared.session.source).toBe('claude')
    expect(prepared.session.fsDeltas).toHaveLength(1)
    expect(prepared.replay.finalFiles.get('/work/app/src/a.ts')).toBe('two\n')
  })

  it('builds an opencode session with the deltas fetched outside the worker', () => {
    const request: PrepareRequest = {
      kind: 'opencode',
      raw: opencodeRaw(),
      deltas: [
        {
          eventId: 'p1',
          files: [
            {
              path: 'C:/work/project/src/a.ts',
              kind: 'modify',
              before: 'one',
              after: 'two',
              binary: false,
            },
          ],
        },
      ],
    }

    const prepared = prepareSession(request)

    expect(prepared.session.events).toHaveLength(1)
    expect(prepared.session.fsDeltas).toHaveLength(1)
    expect(prepared.replay.finalFiles.get('C:/work/project/src/a.ts')).toBe('two')
  })

  it('returns identical steps and final files on repeated preparation', () => {
    const request: PrepareRequest = {
      kind: 'text',
      source: 'codex',
      fileName: 'C:\\work\\rollout-1.jsonl',
      text: codexText(),
    }

    const first = prepareSession(request)
    const second = prepareSession(request)

    expect(second.replay.steps.map((step) => [step.event.id, step.startMs, step.durationMs])).toEqual(
      first.replay.steps.map((step) => [step.event.id, step.startMs, step.durationMs]),
    )
    expect([...second.replay.finalFiles.entries()]).toEqual([...first.replay.finalFiles.entries()])
    expect(second.replay.totalMs).toBe(first.replay.totalMs)
  })
})
