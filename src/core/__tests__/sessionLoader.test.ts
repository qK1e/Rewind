import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpencodeRawSession } from '../adapters/opencode'

const { invoke, prepareSpy } = vi.hoisted(() => ({
  invoke: vi.fn(),
  prepareSpy: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))
vi.mock('../pipeline/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pipeline/client')>()
  return {
    ...actual,
    prepare: (request: Parameters<typeof actual.prepare>[0], signal?: AbortSignal) => {
      prepareSpy(request)
      return actual.prepare(request, signal)
    },
  }
})

import {
  codexOriginFromPath,
  codexSessionListItems,
  createLiveSource,
  loadClaudeSession,
  loadOpencodeSession,
  loadCodexSession,
  loadSessionFromPath,
  sessionKeyId,
  sessionKeySource,
  sessionOptionKey,
} from '../sessionLoader'
import { CodexLiveSource, TextFileLiveSource } from '../live/textSource'
import { OpencodeLiveSource } from '../live/opencodeSource'
import { claudeReadResult, claudeToolResult, claudeToolUse, claudeUser } from './fixtures/claude'
import { opencodeV2Raw, opencodeV2WorktreeRaw } from './fixtures/opencodeV2'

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
      if (command === 'opencode_snapshot_deltas') {
        return Promise.resolve({
          steps: [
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
          unavailable: null,
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })

    const session = await loadOpencodeSession('session-3')

    expect(invoke).toHaveBeenCalledWith('opencode_snapshot_deltas', {
      projectId: 'project-1',
      worktree: 'C:/work/project',
      steps: [
        { eventId: 'p1', worktree: 'C:/work/project', beforeTree: 'tree-a', afterTree: 'tree-b' },
      ],
    })
    expect(session.fsDeltas).toHaveLength(1)
    expect(session.fsDeltas?.[0]).toMatchObject({ eventId: 'p1' })
    expect(session.fsDeltas?.[0].files[0].path).toBe('C:/work/project/src/a.ts')
    expect(session.reconstruction).toBeUndefined()
    expect(session.events[0].kind).toBe('tool')
    if (session.events[0].kind === 'tool') {
      expect(session.events[0].tool).toMatchObject({ path: 'C:/work/project/src/a.ts' })
    }
  })

  it('attaches v2 deltas anchored to the last visible event', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(opencodeV2Raw())
      if (command === 'opencode_snapshot_deltas') {
        return Promise.resolve({
          steps: [
            {
              eventId: 'msg-asst:3',
              files: [
                {
                  path: 'C:/work/project/src/app.ts',
                  kind: 'modify',
                  before: 'one',
                  after: 'two',
                  binary: false,
                },
              ],
            },
          ],
          unavailable: null,
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })

    const session = await loadOpencodeSession('ses_v2')

    expect(invoke).toHaveBeenCalledWith('opencode_snapshot_deltas', {
      projectId: 'project-v2',
      worktree: 'C:/work/project',
      steps: [
        {
          eventId: 'msg-asst:3',
          worktree: 'C:/work/project',
          beforeTree: 'tree-a',
          afterTree: 'tree-b',
        },
      ],
    })
    expect(session.fsDeltas).toHaveLength(1)
    expect(session.fsDeltas?.[0].eventId).toBe('msg-asst:3')
    expect(session.fsDeltas?.[0].files[0].path).toBe('C:/work/project/src/app.ts')
  })

  it('keeps loading and marks reconstruction unavailable when snapshots fail', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(raw())
      return Promise.reject(new Error('snapshot repository not found'))
    })

    const session = await loadOpencodeSession('session-3')

    expect(session.fsDeltas).toBeUndefined()
    expect(session.events).toHaveLength(1)
    expect(session.reconstruction).toEqual({
      status: 'unavailable',
      reason: 'snapshot repository not found',
    })
  })

  it('keeps partial deltas and marks reconstruction unavailable', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(raw())
      if (command === 'opencode_snapshot_deltas') {
        return Promise.resolve({
          steps: [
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
          unavailable: 'git cat-file failed: Not a valid object name tree-b',
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })

    const session = await loadOpencodeSession('session-3')

    expect(session.fsDeltas).toHaveLength(1)
    expect(session.reconstruction).toEqual({
      status: 'unavailable',
      reason: 'git cat-file failed: Not a valid object name tree-b',
    })
  })

  it('requests deltas with the worktree of each step', async () => {
    const worktrees: string[] = []
    invoke.mockImplementation(
      (command: string, args?: { steps?: Array<{ worktree?: string }> }) => {
        if (command === 'opencode_load_session') {
          return Promise.resolve(opencodeV2WorktreeRaw())
        }
        if (command === 'opencode_snapshot_deltas') {
          for (const step of args?.steps ?? []) worktrees.push(step.worktree ?? '')
          return Promise.reject(new Error('snapshot repository not found'))
        }
        return Promise.reject(new Error(`unexpected command ${command}`))
      },
    )

    const session = await loadOpencodeSession('ses_v2_worktree')

    expect(worktrees).toEqual(['C:/work/project-wt/fix-app', 'C:/work/project'])
    expect(session.fsDeltas).toBeUndefined()

    const edit = session.events.find(
      (event) =>
        event.kind === 'tool' && event.tool.name === 'edit_file' && Boolean(event.patch),
    )
    expect(edit?.kind).toBe('tool')
    if (edit?.kind === 'tool') {
      expect(edit.tool).toMatchObject({
        path: 'C:/work/project-wt/fix-app/src/app.ts',
      })
      expect(edit.patch).toContain('+two')
      expect(edit.patchChanges?.[0]).toMatchObject({
        path: 'C:/work/project-wt/fix-app/src/app.ts',
        kind: 'modify',
      })
    }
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

  it('merges subagent rollouts into the parent timeline', async () => {
    const parentPath = 'C:\\work\\root.jsonl'
    const childPath = 'C:\\work\\child.jsonl'
    const parentText = [
      JSON.stringify({
        timestamp: '2026-11-25T08:10:00.000Z',
        type: 'session_meta',
        payload: { id: 'root-1', cwd: 'C:\\work\\demo' },
      }),
      JSON.stringify({
        timestamp: '2026-11-25T08:10:01.000Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'task' }] },
      }),
    ].join('\n')
    const childText = [
      JSON.stringify({
        timestamp: '2026-11-25T08:10:02.000Z',
        type: 'session_meta',
        payload: {
          id: 'child-1',
          cwd: 'C:\\work\\demo',
          thread_source: 'subagent',
          source: {
            subagent: {
              thread_spawn: {
                parent_thread_id: 'root-1',
                depth: 1,
                agent_path: '/root/writer',
              },
            },
          },
        },
      }),
      JSON.stringify({
        timestamp: '2026-11-25T08:10:03.000Z',
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: {
            type: 'FileChange',
            id: 'exec-1',
            changes: {
              'C:\\work\\demo\\src\\new.ts': {
                type: 'add',
                unified_diff: '@@ -0,0 +1 @@\n+one',
              },
            },
            status: 'completed',
          },
        },
      }),
    ].join('\n')

    invoke.mockImplementation((command: string, args?: { path?: string }) => {
      if (command !== 'load_text_session') return Promise.reject(new Error('unexpected command'))
      return Promise.resolve(args?.path === childPath ? childText : parentText)
    })

    const session = await loadCodexSession(parentPath, [
      {
        id: parentPath,
        source: 'codex',
        title: 'root',
        threadId: 'root-1',
      },
      {
        id: childPath,
        source: 'codex',
        title: 'child',
        threadId: 'child-1',
        agent: { threadId: 'child-1', parentThreadId: 'root-1', path: '/root/writer' },
      },
    ])

    expect(invoke).toHaveBeenCalledWith('load_text_session', { path: childPath })
    expect(session.events.map((event) => event.kind)).toEqual(['user_message', 'tool'])
    expect(session.events[1].agent?.path).toBe('/root/writer')
    expect(session.fsDeltas?.[0].eventId).toBe(session.events[1].id)
    expect(session.fsDeltas?.[0].files[0]).toMatchObject({
      path: 'C:/work/demo/src/new.ts',
      kind: 'create',
      after: 'one\n',
    })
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

describe('preparation routing', () => {
  beforeEach(() => {
    invoke.mockReset()
    prepareSpy.mockReset()
  })

  it('routes every text loader through the shared preparation client', async () => {
    const claudeText = [claudeUser('hello')].map((record) => JSON.stringify(record)).join('\n')
    const codexText = JSON.stringify({
      timestamp: '2026-07-08T09:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'codex-1', cwd: 'C:\\work\\demo' },
    })
    invoke.mockImplementation((command: string, args?: { path?: string }) => {
      if (command !== 'load_text_session') return Promise.reject(new Error('unexpected command'))
      return Promise.resolve(args?.path?.includes('codex') ? codexText : claudeText)
    })

    await loadClaudeSession('C:\\logs\\claude.jsonl')
    await loadSessionFromPath('C:\\logs\\claude.jsonl', 'claude')
    await loadCodexSession('C:\\work\\rollout-codex.jsonl')

    expect(prepareSpy.mock.calls.map(([request]) => request.kind)).toEqual([
      'text',
      'text',
      'text',
    ])
  })

  it('routes opencode through the shared preparation client', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'opencode_load_session') return Promise.resolve(raw())
      if (command === 'opencode_snapshot_deltas') {
        return Promise.resolve({ steps: [], unavailable: null })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })

    await loadOpencodeSession('session-3')

    expect(prepareSpy).toHaveBeenCalledTimes(1)
    expect(prepareSpy.mock.calls[0][0]).toMatchObject({ kind: 'opencode' })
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

  it('normalizes verbatim directories for display and search', () => {
    const items = codexSessionListItems([
      {
        id: 'thread-1',
        path: '\\\\?\\C:\\Users\\user\\.codex\\sessions\\rollout-1.jsonl',
        title: 'Verbatim session',
        directory: '\\\\?\\C:\\work\\demo',
        createdAt: 1,
        updatedAt: 2,
        origin: { platform: 'windows' },
      },
    ])

    expect(items[0].directory).toBe('C:/work/demo')
    expect(items[0].id).toBe('\\\\?\\C:\\Users\\user\\.codex\\sessions\\rollout-1.jsonl')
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

describe('createLiveSource', () => {
  it('returns null for generic sources and unsupported sessions', () => {
    expect(createLiveSource(null)).toBeNull()
  })

  it('chooses a text source for Claude and an opencode source for opencode', () => {
    const claude = createLiveSource({ source: 'claude', id: 'C:\\logs\\claude.jsonl' })
    expect(claude).toBeInstanceOf(TextFileLiveSource)
    expect(claude?.source).toBe('claude')

    const opencode = createLiveSource({ source: 'opencode', id: 'ses_1' })
    expect(opencode).toBeInstanceOf(OpencodeLiveSource)
    expect(opencode?.source).toBe('opencode')
  })

  it('includes known subagent rollouts in the codex source', async () => {
    invoke.mockImplementation((command: string) => {
      if (command === 'session_live_read_tail') {
        return Promise.resolve({ text: '', offset: 0, eof: true })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    })
    const source = createLiveSource(
      { source: 'codex', id: 'root.jsonl', threadId: 'root-1' },
      [
        { id: 'root.jsonl', source: 'codex', title: 'root', threadId: 'root-1' },
        {
          id: 'child.jsonl',
          source: 'codex',
          title: 'child',
          threadId: 'child-1',
          agent: { threadId: 'child-1', parentThreadId: 'root-1' },
        },
      ],
    )

    expect(source).toBeInstanceOf(CodexLiveSource)
    await source?.initialRequest()
    expect(invoke).toHaveBeenCalledWith('session_live_read_tail', {
      path: 'root.jsonl',
      offset: 0,
    })
    expect(invoke).toHaveBeenCalledWith('session_live_read_tail', {
      path: 'child.jsonl',
      offset: 0,
    })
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
