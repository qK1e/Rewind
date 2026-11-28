import { describe, expect, it } from 'vitest'
import {
  buildOpencodeSnapshotPlan,
  parseOpencodeSession,
  resolveSessionPath,
  type OpencodeRawSession,
} from '../adapters/opencode'
import { opencodeV2InlineRaw, opencodeV2Raw } from './fixtures/opencodeV2'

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
      {
        id: 'p6',
        message_id: 'm2',
        time_created: 6,
        data: {
          type: 'tool',
          tool: 'read',
          callID: 'call-3',
          state: {
            status: 'completed',
            input: { filePath: 'src/existing.ts' },
            output: '<full file>',
            metadata: {
              truncated: false,
              display: {
                type: 'file',
                path: 'src/existing.ts',
                text: 'export const existing = 1',
                lineStart: 1,
                lineEnd: 1,
                totalLines: 1,
              },
            },
            time: { start: 6, end: 7 },
          },
        },
      },
      {
        id: 'p7',
        message_id: 'm2',
        time_created: 7,
        data: {
          type: 'tool',
          tool: 'read',
          callID: 'call-4',
          state: {
            status: 'completed',
            input: { filePath: 'src/big.ts', offset: 10 },
            output: '<partial file>',
            metadata: {
              truncated: false,
              display: {
                type: 'file',
                path: 'src/big.ts',
                text: 'partial chunk',
                lineStart: 10,
                lineEnd: 20,
                totalLines: 100,
              },
            },
            time: { start: 7, end: 8 },
          },
        },
      },
      { id: 'p5', message_id: 'm2', time_created: 5, data: { type: 'step-start' } },
    ],
  }
}

function rawWithPatch(): OpencodeRawSession {
  return {
    session: { id: 'session-2', title: 'Patch', directory: 'C:/work' },
    messages: [{ id: 'm1', time_created: 1, data: { role: 'assistant' } }],
    parts: [
      {
        id: 'p1',
        message_id: 'm1',
        time_created: 1,
        data: {
          type: 'tool',
          tool: 'edit',
          callID: 'call-1',
          state: {
            status: 'completed',
            input: {
              filePath: 'src/a.ts',
              oldString: 'const a = 1',
              newString: 'const a = 2',
            },
            output: 'Edit applied successfully.',
            metadata: {
              filediff: {
                file: 'src/a.ts',
                patch: '@@ -1 +1 @@\n-const a = 1\n+const a = 2\n',
                additions: 1,
                deletions: 1,
              },
            },
            time: { start: 1, end: 2 },
          },
        },
      },
    ],
  }
}

function rawWithSnapshots(): OpencodeRawSession {
  return {
    session: {
      id: 'session-3',
      project_id: 'project-1',
      title: 'Snapshots',
      directory: 'C:/work/project',
      time_created: 1,
      time_updated: 12,
    },
    messages: [
      { id: 'm1', time_created: 1, data: { role: 'assistant' } },
      { id: 'm2', time_created: 10, data: { role: 'assistant' } },
    ],
    parts: [
      { id: 'p0', message_id: 'm1', time_created: 1, data: { type: 'step-start', snapshot: 'tree-a' } },
      {
        id: 'p1',
        message_id: 'm1',
        time_created: 2,
        data: {
          type: 'tool',
          tool: 'write',
          callID: 'c1',
          state: {
            status: 'completed',
            input: { filePath: 'src/a.ts', content: 'one' },
            time: { start: 2, end: 3 },
          },
        },
      },
      {
        id: 'p2',
        message_id: 'm1',
        time_created: 3,
        data: {
          type: 'tool',
          tool: 'edit',
          callID: 'c2',
          state: {
            status: 'completed',
            input: { filePath: 'src/a.ts', oldString: 'one', newString: 'two' },
            time: { start: 3, end: 4 },
          },
        },
      },
      {
        id: 'p3',
        message_id: 'm1',
        time_created: 4,
        data: {
          type: 'patch',
          hash: 'tree-b',
          files: ['C:/work/project/src/a.ts'],
        },
      },
      { id: 'p4', message_id: 'm1', time_created: 5, data: { type: 'step-finish', snapshot: 'tree-b' } },
      { id: 'p5', message_id: 'm2', time_created: 10, data: { type: 'step-start', snapshot: 'tree-b' } },
      { id: 'p6', message_id: 'm2', time_created: 11, data: { type: 'text', text: 'done' } },
      { id: 'p7', message_id: 'm2', time_created: 12, data: { type: 'step-finish', snapshot: 'tree-c' } },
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
      'tool',
      'tool',
    ])

    const write = session.events[2]
    expect(write.kind).toBe('tool')
    if (write.kind === 'tool') {
      expect(write.tool).toMatchObject({
        name: 'write_file',
        path: 'C:/work/project/src/a.ts',
      })
      expect(write.status).toBe('completed')
      expect(write.durationMs).toBe(5)
    }

    const read = session.events[3]
    expect(read.kind).toBe('tool')
    if (read.kind === 'tool') {
      expect(read.tool).toMatchObject({
        name: 'read_file',
        path: 'C:/work/project/src/existing.ts',
        content: 'export const existing = 1',
      })
      expect(read.output).toBeUndefined()
    }

    const partialRead = session.events[4]
    expect(partialRead.kind).toBe('tool')
    if (partialRead.kind === 'tool') {
      expect(partialRead.tool).toMatchObject({
        name: 'read_file',
        path: 'C:/work/project/src/big.ts',
      })
      expect(partialRead.tool.name === 'read_file' && partialRead.tool.content).toBeUndefined()
    }

    const bash = session.events[5]
    expect(bash.kind).toBe('tool')
    if (bash.kind === 'tool') {
      expect(bash.tool).toMatchObject({ name: 'bash', command: 'npm test' })
      expect(bash.output).toBe('passed')
    }
  })

  it('keeps the unified diff from state.metadata.filediff.patch', () => {
    const session = parseOpencodeSession(rawWithPatch())
    const edit = session.events[0]
    expect(edit.kind).toBe('tool')
    if (edit.kind === 'tool') {
      expect(edit.patch).toContain('-const a = 1')
      expect(edit.patch).toContain('+const a = 2')
    }
  })

  it('does not expose step-start, step-finish or patch parts as events', () => {
    const session = parseOpencodeSession(rawWithSnapshots())
    expect(session.events.map((event) => event.kind)).toEqual([
      'tool',
      'tool',
      'assistant_message',
    ])
  })
})

describe('buildOpencodeSnapshotPlan', () => {
  it('anchors a multi-tool step delta to its last tool event', () => {
    const plan = buildOpencodeSnapshotPlan(rawWithSnapshots())
    expect(plan).not.toBeNull()
    expect(plan?.projectId).toBe('project-1')
    expect(plan?.worktree).toBe('C:/work/project')
    expect(plan?.steps).toHaveLength(2)
    expect(plan?.steps[0]).toMatchObject({
      eventId: 'p2',
      beforeTree: 'tree-a',
      afterTree: 'tree-b',
      files: ['C:/work/project/src/a.ts'],
    })
  })

  it('anchors a step without tools to its last visible event', () => {
    const plan = buildOpencodeSnapshotPlan(rawWithSnapshots())
    expect(plan?.steps[1]).toMatchObject({
      eventId: 'p6',
      beforeTree: 'tree-b',
      afterTree: 'tree-c',
    })
  })

  it('returns null when the session has no project or directory', () => {
    const raw = rawWithSnapshots()
    raw.session.project_id = undefined
    expect(buildOpencodeSnapshotPlan(raw)).toBeNull()
  })
})

describe('parseOpencodeSession for v2', () => {
  it('builds events from data.text and session_part tool parts', () => {
    const session = parseOpencodeSession(opencodeV2Raw())

    expect(session.events.map((event) => event.kind)).toEqual([
      'user_message',
      'reasoning',
      'tool',
      'tool',
      'assistant_message',
    ])

    const user = session.events[0]
    expect(user.kind).toBe('user_message')
    if (user.kind === 'user_message') {
      expect(user.text).toBe('Проверь файл и поправь')
      expect(user.ts).toBe(1000)
    }

    const read = session.events[2]
    expect(read.kind).toBe('tool')
    if (read.kind === 'tool') {
      expect(read.tool).toMatchObject({
        name: 'read_file',
        path: 'C:/work/project/src/app.ts',
      })
      expect(read.output).toBeUndefined()
      expect(read.durationMs).toBe(20)
    }

    const edit = session.events[3]
    expect(edit.kind).toBe('tool')
    if (edit.kind === 'tool') {
      expect(edit.tool).toMatchObject({
        name: 'edit_file',
        path: 'C:/work/project/src/app.ts',
        oldString: 'one',
        newString: 'two',
      })
      expect(edit.output).toBe('Edit applied successfully.')
      expect(edit.durationMs).toBe(100)
    }
  })

  it('unfolds data.content when session_part is empty', () => {
    const session = parseOpencodeSession(opencodeV2InlineRaw())

    expect(session.events.map((event) => event.kind)).toEqual([
      'user_message',
      'reasoning',
      'tool',
    ])

    const shell = session.events[2]
    expect(shell.kind).toBe('tool')
    if (shell.kind === 'tool') {
      expect(shell.tool).toMatchObject({ name: 'bash', command: 'npm test' })
      expect(shell.output).toBe('passed')
      expect(shell.durationMs).toBe(100)
    }
  })

  it('maps error status and unknown tools', () => {
    const raw = opencodeV2Raw()
    raw.parts.push(
      {
        id: 'call-grep',
        message_id: 'msg-asst',
        time_created: 1800,
        data: {
          type: 'tool',
          id: 'call-grep',
          name: 'grep',
          state: {
            status: 'error',
            input: { pattern: 'missing', path: 'src' },
            content: [{ type: 'text', text: 'no matches' }],
          },
          time: { created: 1800, completed: 1850 },
        },
      },
      {
        id: 'call-mystery',
        message_id: 'msg-asst',
        time_created: 1860,
        data: {
          type: 'tool',
          id: 'call-mystery',
          name: 'mystery',
          state: { status: 'completed', input: { value: 1 } },
          time: { created: 1860, completed: 1870 },
        },
      },
    )

    const session = parseOpencodeSession(raw)
    const tools = session.events.filter((event) => event.kind === 'tool')

    const search = tools.find(
      (event) => event.kind === 'tool' && event.tool.name === 'search',
    )
    expect(search?.kind).toBe('tool')
    if (search?.kind === 'tool') {
      expect(search.status).toBe('error')
      expect(search.isError).toBe(true)
    }

    const other = tools.find(
      (event) => event.kind === 'tool' && event.tool.name === 'other',
    )
    expect(other?.kind).toBe('tool')
    if (other?.kind === 'tool') {
      expect(other.tool).toMatchObject({ name: 'other', rawTool: 'mystery' })
    }
  })
})

describe('buildOpencodeSnapshotPlan for v2', () => {
  it('builds steps from message snapshots and anchors the last visible event', () => {
    const plan = buildOpencodeSnapshotPlan(opencodeV2Raw())

    expect(plan).not.toBeNull()
    expect(plan?.projectId).toBe('project-v2')
    expect(plan?.worktree).toBe('C:/work/project')
    expect(plan?.steps).toEqual([
      {
        eventId: 'msg-asst:3',
        beforeTree: 'tree-a',
        afterTree: 'tree-b',
        files: ['C:/work/project/src/app.ts', 'C:/work/project/src/new.ts'],
      },
    ])
  })

  it('uses inline content to find the anchor of an old v2 session', () => {
    const plan = buildOpencodeSnapshotPlan(opencodeV2InlineRaw())

    expect(plan?.steps).toEqual([
      {
        eventId: 'call-old-shell',
        beforeTree: 'tree-old-a',
        afterTree: 'tree-old-b',
        files: ['C:/work/project/src/old.ts'],
      },
    ])
  })

  it('skips snapshots without visible events or without tree changes', () => {
    const withoutParts = opencodeV2Raw()
    withoutParts.parts = []
    expect(buildOpencodeSnapshotPlan(withoutParts)?.steps).toHaveLength(0)

    const withoutChanges = opencodeV2Raw()
    withoutChanges.messages = withoutChanges.messages.slice(0, 2)
    withoutChanges.messages[1] = {
      ...withoutChanges.messages[1],
      data: {
        content: [],
        snapshot: { start: 'tree-b', end: 'tree-b', files: [] },
      },
    }
    expect(buildOpencodeSnapshotPlan(withoutChanges)?.steps).toHaveLength(0)
  })
})

describe('resolveSessionPath', () => {
  it('resolves relative tool paths against the session directory', () => {
    expect(resolveSessionPath('src\\a.ts', 'C:/work/project')).toBe(
      'C:/work/project/src/a.ts',
    )
  })

  it('keeps absolute paths and paths without a directory', () => {
    expect(resolveSessionPath('D:/other/a.ts', 'C:/work/project')).toBe('D:/other/a.ts')
    expect(resolveSessionPath('src/a.ts')).toBe('src/a.ts')
  })
})
