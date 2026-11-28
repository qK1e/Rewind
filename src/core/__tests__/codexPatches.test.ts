import { describe, expect, it } from 'vitest'
import { buildCodexSession } from '../adapters/codex'
import {
  applyFilePatch,
  buildCodexDeltas,
  parseApplyPatch,
  patchFilePaths,
} from '../adapters/codexPatches'

const meta = {
  timestamp: '2026-07-08T09:00:00.000Z',
  type: 'session_meta',
  payload: { id: 'codex-1', cwd: 'C:\\work\\demo' },
}

function patchRecords(callId: string, input: string, paths: string[], success = true) {
  return [
    {
      timestamp: '2026-07-08T09:00:01.000Z',
      type: 'response_item',
      payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: callId, input },
    },
    {
      timestamp: '2026-07-08T09:00:02.000Z',
      type: 'event_msg',
      payload: {
        type: 'patch_apply_end',
        call_id: callId,
        success,
        changes: Object.fromEntries(
          paths.map((path) => [path, { type: 'update', unified_diff: '@@ -1 +1 @@\n-a\n+b' }]),
        ),
      },
    },
  ]
}

function sessionOf(records: unknown[]) {
  return buildCodexSession(records)
}

function fileChangeRecords(
  timestamp: string,
  id: string,
  changes: Record<string, unknown>,
  status = 'completed',
) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'item_completed',
      item: { id, type: 'FileChange', status, changes },
    },
  }
}

describe('parseApplyPatch', () => {
  it('reads add, update, delete and move operations', () => {
    const operations = parseApplyPatch(
      [
        '*** Begin Patch',
        '*** Add File: src/new.ts',
        '+export const a = 1',
        '*** Update File: src/old.ts',
        '*** Move to: src/renamed.ts',
        '@@',
        '-old',
        '+new',
        '*** Delete File: src/gone.ts',
        '*** End Patch',
      ].join('\n'),
    )

    expect(operations.map((operation) => operation.kind)).toEqual([
      'add',
      'update',
      'delete',
    ])
    expect(operations[0].added).toEqual(['export const a = 1'])
    expect(operations[1].moveTo).toBe('src/renamed.ts')
    expect(operations[1].hunks[0]).toEqual([
      { type: '-', text: 'old' },
      { type: '+', text: 'new' },
    ])
    expect(operations[2].path).toBe('src/gone.ts')
  })

  it('reports touched paths', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src\\a.ts',
      '@@',
      '-a',
      '+b',
      '*** Add File: src/b.ts',
      '+b',
      '*** End Patch',
    ].join('\n')
    expect(patchFilePaths(patch)).toEqual(['src/a.ts', 'src/b.ts'])
  })
})

describe('applyFilePatch', () => {
  const hunks = parseApplyPatch(
    ['*** Begin Patch', '*** Update File: a.ts', '@@', ' keep', '-old', '+new', '*** End Patch'].join(
      '\n',
    ),
  )[0].hunks

  it('applies a hunk by context and keeps the trailing newline', () => {
    expect(applyFilePatch('keep\nold\n', hunks)).toBe('keep\nnew\n')
  })

  it('returns null when the context does not match', () => {
    expect(applyFilePatch('other\ncontent\n', hunks)).toBeNull()
  })
})

describe('buildCodexDeltas', () => {
  it('chains a created file into a later update', () => {
    const records = [
      meta,
      ...patchRecords(
        'call_1',
        '*** Begin Patch\n*** Add File: src/a.ts\n+one\n+two\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
      ),
      ...patchRecords(
        'call_2',
        '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-one\n+ONE\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
      ),
    ]

    const session = sessionOf(records)
    const deltas = buildCodexDeltas(session, records)

    expect(deltas).toHaveLength(2)
    expect(deltas[0].files[0]).toMatchObject({
      path: 'C:/work/demo/src/a.ts',
      kind: 'create',
      before: null,
      after: 'one\ntwo\n',
    })
    expect(deltas[1].files[0]).toMatchObject({
      path: 'C:/work/demo/src/a.ts',
      kind: 'modify',
      before: 'one\ntwo\n',
      after: 'ONE\ntwo\n',
    })
    expect(deltas[0].eventId).toBe(session.events[0].id)
  })

  it('does not reconstruct files that existed before the session', () => {
    const records = [
      meta,
      ...patchRecords(
        'call_1',
        '*** Begin Patch\n*** Update File: src/existing.ts\n@@\n-old\n+new\n*** End Patch',
        ['C:\\work\\demo\\src\\existing.ts'],
      ),
    ]

    expect(buildCodexDeltas(sessionOf(records), records)).toEqual([])
  })

  it('reconstructs deletions of known files', () => {
    const records = [
      meta,
      ...patchRecords(
        'call_1',
        '*** Begin Patch\n*** Add File: src/a.ts\n+one\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
      ),
      ...patchRecords(
        'call_2',
        '*** Begin Patch\n*** Delete File: src/a.ts\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
      ),
    ]

    const deltas = buildCodexDeltas(sessionOf(records), records)
    expect(deltas[1].files[0]).toMatchObject({
      kind: 'delete',
      before: 'one\n',
      after: null,
    })
  })

  it('reconstructs moves as delete plus create', () => {
    const records = [
      meta,
      ...patchRecords(
        'call_1',
        '*** Begin Patch\n*** Add File: src/a.ts\n+one\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
      ),
      ...patchRecords(
        'call_2',
        '*** Begin Patch\n*** Update File: src/a.ts\n*** Move to: src/b.ts\n@@\n-one\n+uno\n*** End Patch',
        ['C:\\work\\demo\\src\\b.ts'],
      ),
    ]

    const deltas = buildCodexDeltas(sessionOf(records), records)
    expect(deltas[1].files).toEqual([
      { path: 'C:/work/demo/src/a.ts', kind: 'delete', before: 'one\n', after: null },
      { path: 'C:/work/demo/src/b.ts', kind: 'create', before: null, after: 'uno\n' },
    ])
  })

  it('ignores failed patch applications', () => {
    const records = [
      meta,
      ...patchRecords(
        'call_1',
        '*** Begin Patch\n*** Add File: src/a.ts\n+one\n*** End Patch',
        ['C:\\work\\demo\\src\\a.ts'],
        false,
      ),
    ]

    expect(buildCodexDeltas(sessionOf(records), records)).toEqual([])
  })

  it('reconstructs a FileChange add from content and chains a later update', () => {
    const records = [
      meta,
      fileChangeRecords('2026-07-08T09:00:01.000Z', 'call_add', {
        'src/a.ts': { type: 'add', content: 'one\ntwo\n' },
      }),
      fileChangeRecords('2026-07-08T09:00:02.000Z', 'call_update', {
        'src/a.ts': {
          type: 'update',
          unified_diff: '@@ -1,2 +1,2 @@\n one\n-two\n+TWO',
        },
      }),
    ]

    const session = sessionOf(records)
    const deltas = buildCodexDeltas(session, records)

    expect(deltas).toHaveLength(2)
    expect(deltas[0].files[0]).toMatchObject({
      path: 'C:/work/demo/src/a.ts',
      kind: 'create',
      before: null,
      after: 'one\ntwo\n',
    })
    expect(deltas[1].files[0]).toMatchObject({
      path: 'C:/work/demo/src/a.ts',
      kind: 'modify',
      before: 'one\ntwo\n',
      after: 'one\nTWO\n',
    })
  })

  it('does not reconstruct a FileChange add without content or diff', () => {
    const records = [
      meta,
      fileChangeRecords('2026-07-08T09:00:01.000Z', 'call_add', {
        'src/a.ts': { type: 'add' },
      }),
    ]

    expect(buildCodexDeltas(sessionOf(records), records)).toEqual([])
  })
})
