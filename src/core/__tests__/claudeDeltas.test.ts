import { describe, expect, it } from 'vitest'
import { buildClaudeSession } from '../adapters/claude'
import { buildClaudeDeltas } from '../adapters/claudeDeltas'
import { buildReplay, filesAt, sessionChangeIndices } from '../engine/replay'
import {
  claudeReadResult,
  claudeToolResult,
  claudeToolUse,
  claudeUser,
} from './fixtures/claude'

function build(records: unknown[]) {
  const session = buildClaudeSession(records)
  return { session, deltas: buildClaudeDeltas(session, records) }
}

describe('buildClaudeDeltas', () => {
  it('reconstructs a created file', () => {
    const records = [
      claudeUser('create a file'),
      claudeToolUse('write-1', 'Write', {
        file_path: 'src/new.ts',
        content: 'export const a = 1\n',
      }),
      claudeToolResult('write-1', {
        type: 'create',
        filePath: '/work/app/src/new.ts',
        content: 'export const a = 1\n',
        originalFile: null,
        structuredPatch: [],
      }),
    ]

    const { session, deltas } = build(records)
    expect(deltas).toHaveLength(1)
    expect(deltas[0].eventId).toBe(session.events[1].id)
    expect(deltas[0].files[0]).toEqual({
      path: '/work/app/src/new.ts',
      kind: 'create',
      before: null,
      after: 'export const a = 1\n',
    })
  })

  it('reconstructs an edit of a pre-existing file without a read', () => {
    const records = [
      claudeUser('edit a file'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', {
        filePath: '/work/app/src/a.ts',
        oldString: 'one',
        newString: 'two',
        replaceAll: false,
        originalFile: 'one\ntail\n',
        structuredPatch: [],
        userModified: false,
      }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(1)
    expect(deltas[0].files[0]).toEqual({
      path: '/work/app/src/a.ts',
      kind: 'modify',
      before: 'one\ntail\n',
      after: 'two\ntail\n',
    })
  })

  it('chains edits from a created file', () => {
    const records = [
      claudeUser('create and edit'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'one\n' }),
      claudeToolResult('write-1', {
        type: 'create',
        content: 'one\n',
        originalFile: null,
      }),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', { text: 'updated' }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(2)
    expect(deltas[1].files[0]).toMatchObject({
      kind: 'modify',
      before: 'one\n',
      after: 'two\n',
    })
  })

  it('uses read content when an edit has no structured result', () => {
    const records = [
      claudeUser('read then edit'),
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', claudeReadResult('one\n')),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', undefined),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(1)
    expect(deltas[0].files[0]).toMatchObject({ before: 'one\n', after: 'two\n' })
  })

  it('applies MultiEdit edits sequentially', () => {
    const records = [
      claudeUser('multi edit'),
      claudeToolUse('multi-1', 'MultiEdit', {
        file_path: 'src/a.ts',
        edits: [
          { old_string: 'one', new_string: 'ONE' },
          { old_string: 'two', new_string: 'TWO', replace_all: true },
        ],
      }),
      claudeToolResult('multi-1', {
        filePath: '/work/app/src/a.ts',
        originalFileContents: 'one two two\n',
        edits: [],
        userModified: false,
      }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(1)
    expect(deltas[0].files[0]).toEqual({
      path: '/work/app/src/a.ts',
      kind: 'modify',
      before: 'one two two\n',
      after: 'ONE TWO TWO\n',
    })
  })

  it('skips user-modified, errored and unmatched edits', () => {
    const userModified = build([
      claudeUser('modified'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', {
        originalFile: 'one\n',
        oldString: 'one',
        newString: 'two',
        userModified: true,
      }),
    ])
    expect(userModified.deltas).toEqual([])

    const errored = build([
      claudeUser('failed'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', { originalFile: 'one\n' }, { isError: true }),
    ])
    expect(errored.deltas).toEqual([])

    const unmatched = build([
      claudeUser('unmatched'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'missing',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', { originalFile: 'one\n' }),
    ])
    expect(unmatched.deltas).toEqual([])
  })

  it('skips an edit with unknown initial content', () => {
    const records = [
      claudeUser('unknown'),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', undefined),
    ]
    expect(build(records).deltas).toEqual([])
  })
})

describe('Claude replay integration', () => {
  const records = [
    claudeUser('update the app'),
    claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
    claudeToolResult('read-1', claudeReadResult('let a = 1\n')),
    claudeToolUse('edit-1', 'Edit', {
      file_path: 'src/a.ts',
      old_string: '1',
      new_string: '2',
    }),
    claudeToolResult('edit-1', {
      originalFile: 'let a = 1\n',
      oldString: '1',
      newString: '2',
      replaceAll: false,
      userModified: false,
    }),
    claudeToolUse('write-1', 'Write', {
      file_path: 'src/b.ts',
      content: 'export const b = 2\n',
    }),
    claudeToolResult('write-1', {
      type: 'create',
      content: 'export const b = 2\n',
      originalFile: null,
    }),
    claudeToolUse('bash-1', 'Bash', { command: 'echo done' }),
    claudeToolResult('bash-1', { stdout: 'done\n', stderr: '', interrupted: false }),
  ]

  const { session, deltas } = build(records)
  session.fsDeltas = deltas
  const replay = buildReplay(session)
  const finalFiles = filesAt(replay, replay.steps.length)

  it('has no replay conflicts', () => {
    expect(deltas).toHaveLength(2)
    expect(replay.steps.some((step) => step.conflict)).toBe(false)
  })

  it('reconstructs the final file state', () => {
    expect(finalFiles.get('/work/app/src/a.ts')).toBe('let a = 2\n')
    expect(finalFiles.get('/work/app/src/b.ts')).toBe('export const b = 2\n')
  })

  it('includes edit and write steps in change navigation', () => {
    const indices = sessionChangeIndices(replay.steps)
    expect(indices).toHaveLength(2)
    const changed = indices.map((index) => replay.steps[index].event)
    expect(changed.every((event) => event.kind === 'tool')).toBe(true)
    if (changed.every((event) => event.kind === 'tool')) {
      expect(changed.map((event) => event.tool.name)).toEqual(['edit_file', 'write_file'])
    }
  })
})
