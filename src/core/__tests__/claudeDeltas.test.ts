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

describe('Claude Bash reconstruction', () => {
  function bash(callId: string, command: string, result: unknown, isError = false) {
    return [
      claudeToolUse(callId, 'Bash', { command }),
      claudeToolResult(callId, result, { isError }),
    ]
  }

  it('deletes a known file from rm and forgets its content', () => {
    const records = [
      claudeUser('rm'),
      claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'a\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'a\n', originalFile: null }),
      ...bash('rm-1', 'rm notes.txt', { stdout: '', stderr: '', interrupted: false }),
      claudeToolUse('write-2', 'Write', { file_path: 'notes.txt', content: 'b\n' }),
      claudeToolResult('write-2', { type: 'create', content: 'b\n', originalFile: null }),
    ]

    const { deltas } = build(records)
    expect(deltas.map((delta) => delta.files[0].kind)).toEqual(['create', 'delete', 'create'])
    expect(deltas[1].files[0]).toEqual({
      path: '/work/app/notes.txt',
      kind: 'delete',
      before: 'a\n',
      after: null,
    })
    expect(deltas[2].files[0].before).toBeNull()
  })

  it('does not delete a file with unknown content', () => {
    const records = [
      claudeUser('rm unknown'),
      ...bash('rm-1', 'rm build.log', { stdout: '', stderr: '', interrupted: false }),
    ]
    expect(build(records).deltas).toEqual([])
  })

  it('reconstructs a move as delete plus create', () => {
    const records = [
      claudeUser('mv'),
      claudeToolUse('write-1', 'Write', { file_path: 'a.ts', content: 'export const a = 1\n' }),
      claudeToolResult('write-1', {
        type: 'create',
        content: 'export const a = 1\n',
        originalFile: null,
      }),
      ...bash('mv-1', 'git mv a.ts b.ts', { stdout: '', stderr: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(2)
    expect(deltas[1].files).toEqual([
      { path: '/work/app/a.ts', kind: 'delete', before: 'export const a = 1\n', after: null },
      { path: '/work/app/b.ts', kind: 'create', before: null, after: 'export const a = 1\n' },
    ])
  })

  it('creates and modifies files from heredoc writes', () => {
    const created = build([
      claudeUser('heredoc create'),
      ...bash('write-1', "cat > notes.md <<'EOF'\n# Notes\nEOF", {
        stdout: '',
        stderr: '',
        interrupted: false,
      }),
    ])
    expect(created.deltas).toHaveLength(1)
    expect(created.deltas[0].files[0]).toEqual({
      path: '/work/app/notes.md',
      kind: 'create',
      before: null,
      after: '# Notes\n',
    })

    const modified = build([
      claudeUser('heredoc modify'),
      claudeToolUse('write-1', 'Write', { file_path: 'notes.md', content: 'old\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'old\n', originalFile: null }),
      ...bash('write-2', 'cat > notes.md << EOF\nnew\nEOF', {
        stdout: '',
        stderr: '',
        interrupted: false,
      }),
    ])
    expect(modified.deltas).toHaveLength(2)
    expect(modified.deltas[1].files[0]).toMatchObject({
      path: '/work/app/notes.md',
      kind: 'modify',
      before: 'old\n',
      after: 'new\n',
    })
  })

  it('copies a known file into a new file', () => {
    const records = [
      claudeUser('cp create'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'export const a = 1\n' }),
      claudeToolResult('write-1', {
        type: 'create',
        content: 'export const a = 1\n',
        originalFile: null,
      }),
      ...bash('cp-1', 'cp src/a.ts src/b.ts', { stdout: '', stderr: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(2)
    expect(deltas[1].files[0]).toEqual({
      path: '/work/app/src/b.ts',
      kind: 'create',
      before: null,
      after: 'export const a = 1\n',
    })
  })

  it('overwrites a known copy target', () => {
    const records = [
      claudeUser('cp modify'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'new\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'new\n', originalFile: null }),
      claudeToolUse('write-2', 'Write', { file_path: 'src/b.ts', content: 'old\n' }),
      claudeToolResult('write-2', { type: 'create', content: 'old\n', originalFile: null }),
      ...bash('cp-1', 'cp -f src/a.ts src/b.ts', { stdout: '', stderr: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(3)
    expect(deltas[2].files[0]).toEqual({
      path: '/work/app/src/b.ts',
      kind: 'modify',
      before: 'old\n',
      after: 'new\n',
    })
  })

  it('skips copies with an unknown source or a directory target', () => {
    expect(
      build([
        claudeUser('cp unknown source'),
        ...bash('cp-1', 'cp build/a.ts src/b.ts', { stdout: '', stderr: '', interrupted: false }),
      ]).deltas,
    ).toEqual([])

    const directory = build([
      claudeUser('cp into directory'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'a\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'a\n', originalFile: null }),
      claudeToolUse('write-2', 'Write', { file_path: 'src/dir/x.ts', content: 'x\n' }),
      claudeToolResult('write-2', { type: 'create', content: 'x\n', originalFile: null }),
      ...bash('cp-1', 'cp src/a.ts src/dir', { stdout: '', stderr: '', interrupted: false }),
    ])
    expect(directory.deltas).toHaveLength(2)
  })

  it('applies a sed substitution to a known file', () => {
    const global = build([
      claudeUser('sed global'),
      claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'foo foo\ntail\n' }),
      claudeToolResult('write-1', {
        type: 'create',
        content: 'foo foo\ntail\n',
        originalFile: null,
      }),
      ...bash('sed-1', "sed -i 's/foo/bar/g' notes.txt", { stdout: '' }),
    ])
    expect(global.deltas).toHaveLength(2)
    expect(global.deltas[1].files[0]).toEqual({
      path: '/work/app/notes.txt',
      kind: 'modify',
      before: 'foo foo\ntail\n',
      after: 'bar bar\ntail\n',
    })

    const first = build([
      claudeUser('sed first'),
      claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'foo foo\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'foo foo\n', originalFile: null }),
      ...bash('sed-1', "sed -i 's/foo/bar/' notes.txt", { stdout: '' }),
    ])
    expect(first.deltas[1].files[0]).toMatchObject({
      kind: 'modify',
      before: 'foo foo\n',
      after: 'bar foo\n',
    })
  })

  it('skips sed when nothing matches or the file is unknown', () => {
    const missing = build([
      claudeUser('sed missing'),
      claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'foo\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'foo\n', originalFile: null }),
      ...bash('sed-1', "sed -i 's/absent/value/g' notes.txt", { stdout: '' }),
    ])
    expect(missing.deltas).toHaveLength(1)
    expect(missing.deltas[0].files[0].after).toBe('foo\n')

    expect(
      build([
        claudeUser('sed unknown'),
        ...bash('sed-1', "sed -i 's/a/b/g' src/app.ts", { stdout: '' }),
      ]).deltas,
    ).toEqual([])
  })

  it('deletes every known file under a recursive target', () => {
    const records = [
      claudeUser('recursive rm'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'a\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'a\n', originalFile: null }),
      claudeToolUse('write-2', 'Write', { file_path: 'src/lib/b.ts', content: 'b\n' }),
      claudeToolResult('write-2', { type: 'create', content: 'b\n', originalFile: null }),
      claudeToolUse('write-3', 'Write', { file_path: 'src2/c.ts', content: 'c\n' }),
      claudeToolResult('write-3', { type: 'create', content: 'c\n', originalFile: null }),
      ...bash('rm-1', 'rm -rf src', { stdout: '', stderr: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(4)
    expect(deltas[3].files).toEqual([
      { path: '/work/app/src/a.ts', kind: 'delete', before: 'a\n', after: null },
      { path: '/work/app/src/lib/b.ts', kind: 'delete', before: 'b\n', after: null },
    ])
  })

  it('skips a recursive delete without known files', () => {
    const records = [
      claudeUser('recursive rm unknown'),
      ...bash('rm-1', 'rm -r vendor', { stdout: '', stderr: '', interrupted: false }),
    ]
    expect(build(records).deltas).toEqual([])
  })

  it('restores an edited file to its session baseline', () => {
    const records = [
      claudeUser('restore modified'),
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', claudeReadResult('one\n')),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', {
        originalFile: 'one\n',
        oldString: 'one',
        newString: 'two',
        replaceAll: false,
        userModified: false,
      }),
      ...bash('restore-1', 'git restore src/a.ts', { stdout: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(2)
    expect(deltas[1].files[0]).toEqual({
      path: '/work/app/src/a.ts',
      kind: 'modify',
      before: 'two\n',
      after: 'one\n',
    })
  })

  it('restores a deleted file as a created file', () => {
    const records = [
      claudeUser('restore deleted'),
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', claudeReadResult('one\n')),
      ...bash('rm-1', 'rm src/a.ts', { stdout: '', stderr: '', interrupted: false }),
      ...bash('restore-1', 'git checkout -- src/a.ts', { stdout: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas).toHaveLength(2)
    expect(deltas[1].files[0]).toEqual({
      path: '/work/app/src/a.ts',
      kind: 'create',
      before: null,
      after: 'one\n',
    })
  })

  it('keeps the first known baseline after later reads', () => {
    const records = [
      claudeUser('restore baseline'),
      claudeToolUse('read-1', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-1', claudeReadResult('one\n')),
      claudeToolUse('edit-1', 'Edit', {
        file_path: 'src/a.ts',
        old_string: 'one',
        new_string: 'two',
      }),
      claudeToolResult('edit-1', {
        originalFile: 'one\n',
        oldString: 'one',
        newString: 'two',
        replaceAll: false,
      }),
      claudeToolUse('read-2', 'Read', { file_path: 'src/a.ts' }),
      claudeToolResult('read-2', claudeReadResult('two\n')),
      ...bash('restore-1', 'git restore src/a.ts', { stdout: '', interrupted: false }),
    ]

    const { deltas } = build(records)
    expect(deltas[deltas.length - 1].files[0]).toMatchObject({
      path: '/work/app/src/a.ts',
      kind: 'modify',
      before: 'two\n',
      after: 'one\n',
    })
  })

  it('skips restore without a known baseline', () => {
    const records = [
      claudeUser('restore create'),
      claudeToolUse('write-1', 'Write', { file_path: 'src/a.ts', content: 'new\n' }),
      claudeToolResult('write-1', { type: 'create', content: 'new\n', originalFile: null }),
      ...bash('restore-1', 'git restore src/a.ts', { stdout: '', interrupted: false }),
    ]
    expect(build(records).deltas).toHaveLength(1)
  })

  it('skips errored, interrupted, unrecognized and resultless commands', () => {
    expect(
      build([
        claudeUser('failed'),
        claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'a\n' }),
        claudeToolResult('write-1', { type: 'create', content: 'a\n', originalFile: null }),
        ...bash('rm-1', 'rm notes.txt', { stdout: '', stderr: 'missing' }, true),
      ]).deltas,
    ).toHaveLength(1)

    expect(
      build([
        claudeUser('interrupted'),
        claudeToolUse('write-1', 'Write', { file_path: 'notes.txt', content: 'a\n' }),
        claudeToolResult('write-1', { type: 'create', content: 'a\n', originalFile: null }),
        ...bash('rm-1', 'rm notes.txt', { stdout: '', interrupted: true }),
      ]).deltas,
    ).toHaveLength(1)

    expect(
      build([
        claudeUser('sed'),
        ...bash('sed-1', "sed -i 's/a/b/' src/app.ts", { stdout: '' }),
      ]).deltas,
    ).toEqual([])

    expect(
      build([
        claudeUser('no result'),
        claudeToolUse('rm-1', 'Bash', { command: 'rm notes.txt' }),
        claudeToolResult('rm-1', undefined),
      ]).deltas,
    ).toEqual([])
  })
})

describe('Claude NotebookEdit reconstruction', () => {
  const notebookText = (source: string, indent = '  ') =>
    `${JSON.stringify(
      {
        cells: [{ cell_type: 'markdown', id: 'cell-1', metadata: {}, source: [source] }],
        metadata: {},
        nbformat: 4,
        nbformat_minor: 5,
      },
      null,
      indent,
    )}\n`

  function seedNotebook(content: string) {
    return [
      claudeToolUse('write-1', 'Write', { file_path: 'analysis.ipynb', content }),
      claudeToolResult('write-1', { type: 'create', content, originalFile: null }),
    ]
  }

  it('patches a replaced cell in a known notebook', () => {
    const records = [
      claudeUser('notebook'),
      ...seedNotebook(notebookText('old line')),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        cell_type: 'markdown',
        edit_mode: 'replace',
        new_source: 'new line',
      }),
      claudeToolResult('nb-1', { old_source: 'old line', new_source: 'new line' }),
    ]

    const { session, deltas } = build(records)
    expect(deltas).toHaveLength(2)
    const file = deltas[1].files[0]
    expect(file.kind).toBe('modify')
    expect(file.path).toBe('/work/app/analysis.ipynb')
    expect(file.before).toBe(notebookText('old line'))
    expect(file.after?.endsWith('\n')).toBe(true)
    expect(JSON.parse(file.after ?? '').cells[0].source).toEqual(['new line'])

    const tool = session.events.find(
      (event) => event.kind === 'tool' && event.callId === 'nb-1',
    )
    expect(tool?.kind === 'tool' && tool.tool).toMatchObject({
      name: 'notebook_edit',
      oldSource: 'old line',
      newSource: 'new line',
    })
  })

  it('keeps the original indentation of the notebook', () => {
    const records = [
      claudeUser('notebook tabs'),
      ...seedNotebook(notebookText('old', '\t')),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        edit_mode: 'replace',
        new_source: 'new',
      }),
      claudeToolResult('nb-1', { old_source: 'old', new_source: 'new' }),
    ]

    const after = build(records).deltas[1].files[0].after ?? ''
    expect(after).toContain('\n\t"cells"')
  })

  it('leaves an unknown notebook without a file delta', () => {
    const records = [
      claudeUser('unknown notebook'),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        edit_mode: 'replace',
        new_source: 'new line',
      }),
      claudeToolResult('nb-1', { old_source: 'old line', new_source: 'new line' }),
    ]

    const { session, deltas } = build(records)
    expect(deltas).toEqual([])
    const tool = session.events.find(
      (event) => event.kind === 'tool' && event.callId === 'nb-1',
    )
    expect(tool?.kind === 'tool' && tool.tool).toMatchObject({
      oldSource: 'old line',
      newSource: 'new line',
    })
  })

  it('does not patch a notebook for delete, insert, missing cells or invalid json', () => {
    const deleted = build([
      claudeUser('delete cell'),
      ...seedNotebook(notebookText('old')),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        edit_mode: 'delete',
      }),
      claudeToolResult('nb-1', { old_source: 'old' }),
    ])
    expect(deleted.deltas).toHaveLength(1)

    const inserted = build([
      claudeUser('insert cell'),
      ...seedNotebook(notebookText('old')),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        edit_mode: 'insert',
        new_source: 'new',
      }),
      claudeToolResult('nb-1', {}),
    ])
    expect(inserted.deltas).toHaveLength(1)

    const missing = build([
      claudeUser('missing cell'),
      ...seedNotebook(notebookText('old')),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'other',
        edit_mode: 'replace',
        new_source: 'new',
      }),
      claudeToolResult('nb-1', {}),
    ])
    expect(missing.deltas).toHaveLength(1)

    const invalid = build([
      claudeUser('invalid json'),
      ...seedNotebook('not json'),
      claudeToolUse('nb-1', 'NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        edit_mode: 'replace',
        new_source: 'new',
      }),
      claudeToolResult('nb-1', {}),
    ])
    expect(invalid.deltas).toHaveLength(1)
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
