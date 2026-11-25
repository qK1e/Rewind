import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpencodeRawSession } from '../adapters/opencode'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))

import {
  codexOriginFromPath,
  codexSessionListItems,
  loadClaudeSession,
  loadOpencodeSession,
  loadCodexSession,
  loadSessionFromPath,
  sessionKeyId,
  sessionKeySource,
  sessionOptionKey,
} from '../sessionLoader'
import { claudeReadResult, claudeToolResult, claudeToolUse, claudeUser } from './fixtures/claude'

function raw(): OpencodeRawSession {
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
      { id: 'p0', message_id: 'm1', time_created: 1, data: { type: 'step-start', snapshot: 'tree-a' } },
      {
        id: 'p1',
        message_id: 'm1',
        time_created: 2,
        data: {
          type: 'tool',
          tool: 'edit',
          callID: 'c1',
          state: {
            status: 'completed',
            input: { filePath: 'src/a.ts', oldString: 'one', newString: 'two' },
            time: { start: 2, end: 3 },
          },
        },
      },
      { id: 'p2', message_id: 'm1', time_created: 4, data: { type: 'step-finish', snapshot: 'tree-b' } },
    ],
  }
}

describe('loadOpencodeSession', () => {
  beforeEach(() => {
    invoke.mockReset()
  })

  it('attaches reconstructed deltas with paths matching tool paths', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(raw())
      if (command === 'opencode_snapshot_delta') {
        return Promise.resolve([
          {
            path: 'C:/work/project/src/a.ts',
            kind: 'modify',
            before: 'one',
            after: 'two',
            binary: false,
          },
        ])
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })

    const session = await loadOpencodeSession('session-3')

    expect(invoke).toHaveBeenCalledWith('opencode_snapshot_delta', {
      projectId: 'project-1',
      worktree: 'C:/work/project',
      beforeTree: 'tree-a',
      afterTree: 'tree-b',
    })
    expect(session.fsDeltas).toHaveLength(1)
    expect(session.fsDeltas?.[0]).toMatchObject({ eventId: 'p1' })
    expect(session.fsDeltas?.[0].files[0].path).toBe('C:/work/project/src/a.ts')
    expect(session.events[0].kind).toBe('tool')
    if (session.events[0].kind === 'tool') {
      expect(session.events[0].tool).toMatchObject({ path: 'C:/work/project/src/a.ts' })
    }
  })

  it('keeps loading when snapshot data is unavailable', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(raw())
      return Promise.reject(new Error('snapshot repository not found'))
    })

    const session = await loadOpencodeSession('session-3')

    expect(session.fsDeltas).toBeUndefined()
    expect(session.events).toHaveLength(1)
  })

  it('does not request snapshots when the session has no project id', async () => {
    const withoutProject = raw()
    withoutProject.session.project_id = undefined
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(withoutProject)
      return Promise.reject(new Error('should not be called'))
    })

    const session = await loadOpencodeSession('session-3')

    expect(session.fsDeltas).toBeUndefined()
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})

function codexText() {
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
        input: '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-one\n+two\n*** End Patch',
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
          'C:\\work\\demo\\src\\a.ts': { type: 'update', unified_diff: '@@ -1 +1 @@\n-one\n+two' },
        },
      },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join('\n')
}

describe('loadCodexSession', () => {
  beforeEach(() => {
    invoke.mockReset()
  })

  it('attaches reconstructed deltas when the base content is known', async () => {
    const text = [
      codexText(),
      JSON.stringify({
        timestamp: '2026-07-08T09:00:03.000Z',
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'apply_patch',
          call_id: 'call_2',
          input: '*** Begin Patch\n*** Add File: src/b.ts\n+one\n*** End Patch',
        },
      }),
      JSON.stringify({
        timestamp: '2026-07-08T09:00:04.000Z',
        type: 'event_msg',
        payload: {
          type: 'patch_apply_end',
          call_id: 'call_2',
          success: true,
          changes: {
            'C:\\work\\demo\\src\\b.ts': { type: 'add', unified_diff: '@@ -0,0 +1 @@\n+one' },
          },
        },
      }),
    ].join('\n')

    invoke.mockResolvedValue(text)
    const session = await loadCodexSession('C:\\work\\rollout-1.jsonl')

    expect(invoke).toHaveBeenCalledWith('load_text_session', { path: 'C:\\work\\rollout-1.jsonl' })
    expect(session.source).toBe('codex')
    expect(session.origin).toEqual({ platform: 'windows' })
    expect(session.fsDeltas).toHaveLength(1)
    expect(session.fsDeltas?.[0].files[0]).toMatchObject({
      path: 'C:/work/demo/src/b.ts',
      kind: 'create',
      after: 'one\n',
    })
  })

  it('leaves fsDeltas undefined when the base content is unknown', async () => {
    invoke.mockResolvedValue(codexText())
    const session = await loadCodexSession('C:\\work\\rollout-2.jsonl')

    expect(session.fsDeltas).toBeUndefined()
    expect(session.events).toHaveLength(1)
    if (session.events[0].kind === 'tool') {
      expect(session.events[0].patch).toContain('-one')
      expect(session.events[0].patchChanges?.map((change) => change.path)).toEqual([
        'C:/work/demo/src/a.ts',
      ])
    }
  })
})

describe('loadClaudeSession', () => {
  const text = [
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

  beforeEach(() => {
    invoke.mockReset()
  })

  it('attaches reconstructed deltas when content is known', async () => {
    invoke.mockResolvedValue(text)
    const session = await loadClaudeSession('C:\\logs\\claude.jsonl')

    expect(invoke).toHaveBeenCalledWith('load_text_session', {
      path: 'C:\\logs\\claude.jsonl',
    })
    expect(session.source).toBe('claude')
    expect(session.fsDeltas).toHaveLength(1)
    expect(session.fsDeltas?.[0].files[0]).toMatchObject({
      path: '/work/app/src/a.ts',
      kind: 'modify',
      before: 'one\n',
      after: 'two\n',
    })
  })

  it('routes claude files through the Claude loader', async () => {
    invoke.mockResolvedValue(text)
    const session = await loadSessionFromPath('C:\\logs\\claude.jsonl', 'claude')
    expect(session.fsDeltas).toHaveLength(1)
  })

  it('leaves fsDeltas undefined when nothing can be reconstructed', async () => {
    const onlyEdit = [
      claudeUser('unknown state'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', undefined),
    ]
      .map((record) => JSON.stringify(record))
      .join('\n')

    invoke.mockResolvedValue(onlyEdit)
    const session = await loadClaudeSession('C:\\logs\\claude.jsonl')
    expect(session.fsDeltas).toBeUndefined()
    expect(session.events).toHaveLength(2)
  })
})

describe('codex session list mapping', () => {
  it('keeps the rollout path as the id and fills missing origins from the path', () => {
    const items = codexSessionListItems([
      {
        id: 'thread-1',
        path: 'C:\\Users\\user\\.codex\\sessions\\rollout-1.jsonl',
        title: '  Windows session  ',
        directory: 'C:\\work\\demo',
        createdAt: 1,
        updatedAt: 2,
        origin: { platform: 'windows' },
      },
      {
        id: 'thread-2',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\sessions\\rollout-2.jsonl',
        title: '',
        directory: '/home/user/project',
        createdAt: 3,
        updatedAt: 4,
      },
    ])

    expect(items.map((item) => item.id)).toEqual([
      'C:\\Users\\user\\.codex\\sessions\\rollout-1.jsonl',
      '\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\sessions\\rollout-2.jsonl',
    ])
    expect(items[0]).toMatchObject({
      source: 'codex',
      title: 'Windows session',
      origin: { platform: 'windows' },
    })
    expect(items[1]).toMatchObject({
      title: 'Codex session',
      origin: { platform: 'wsl', distro: 'Ubuntu' },
    })
    expect(sessionOptionKey(items[1])).toBe(`codex:${items[1].id}`)
  })

  it('detects WSL origins from both UNC prefixes', () => {
    expect(
      codexOriginFromPath('\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\rollout.jsonl'),
    ).toEqual({ platform: 'wsl', distro: 'Ubuntu' })
    expect(
      codexOriginFromPath('\\\\wsl$\\Debian\\home\\user\\.codex\\rollout.jsonl'),
    ).toEqual({ platform: 'wsl', distro: 'Debian' })
    expect(codexOriginFromPath('C:\\Users\\user\\.codex\\rollout.jsonl')).toEqual({
      platform: 'windows',
    })
    expect(codexOriginFromPath('')).toBeUndefined()
  })
})

describe('session keys', () => {
  it('round-trips the codex source and path', () => {
    const key = sessionOptionKey({
      id: 'C:\\work\\rollout-1.jsonl',
      source: 'codex',
      title: 'Codex',
    })
    expect(key).toBe('codex:C:\\work\\rollout-1.jsonl')
    expect(sessionKeySource(key)).toBe('codex')
    expect(sessionKeyId(key)).toBe('C:\\work\\rollout-1.jsonl')
  })

  it('returns null for keys without a known source', () => {
    expect(sessionKeySource('session-3')).toBeNull()
    expect(sessionKeyId('session-3')).toBe('session-3')
  })
})
