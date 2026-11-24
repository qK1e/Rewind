import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpencodeRawSession } from '../adapters/opencode'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))

import { loadOpencodeSession } from '../sessionLoader'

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
