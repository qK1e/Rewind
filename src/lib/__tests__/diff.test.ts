import { describe, expect, it } from 'vitest'
import {
  buildUnifiedDiff,
  changedLineNumbers,
  diffLineStats,
  parseUnifiedDiff,
  unifiedDiffStats,
} from '../diff'

describe('diffLineStats', () => {
  it('counts added lines for a new file', () => {
    expect(diffLineStats('', 'a\nb\nc')).toEqual({ added: 3, removed: 0 })
  })

  it('counts changed lines in the middle', () => {
    expect(diffLineStats('a\nb\nc', 'a\nB\nc')).toEqual({ added: 1, removed: 1 })
  })

  it('ignores common prefix and suffix', () => {
    expect(diffLineStats('a\nb\nc\nd', 'a\nb\nc\nd\ne')).toEqual({
      added: 1,
      removed: 0,
    })
  })
})

const PATCH = [
  'Index: src/a.ts',
  '===================================================================',
  '--- src/a.ts',
  '+++ src/a.ts',
  '@@ -1,2 +1,3 @@',
  ' const a = 1',
  '-const b = 2',
  '+const b = 3',
  '+const c = 4',
  '',
].join('\n')

describe('parseUnifiedDiff', () => {
  it('classifies headers, hunks, additions, deletions and context', () => {
    expect(parseUnifiedDiff(PATCH).map((line) => line.kind)).toEqual([
      'meta',
      'meta',
      'meta',
      'meta',
      'hunk',
      'context',
      'del',
      'add',
      'add',
    ])
  })

  it('handles Windows line endings and empty patches', () => {
    expect(parseUnifiedDiff('+a\r\n-b\r\n')).toEqual([
      { kind: 'add', text: '+a' },
      { kind: 'del', text: '-b' },
    ])
    expect(parseUnifiedDiff('')).toEqual([])
  })
})

describe('buildUnifiedDiff', () => {
  it('builds a creation diff with a valid hunk header', () => {
    expect(buildUnifiedDiff('src/a.ts', '', 'a\nb')).toBe(
      [
        '--- src/a.ts',
        '+++ src/a.ts',
        '@@ -0,0 +1,2 @@',
        '+a',
        '+b',
        '',
      ].join('\n'),
    )
  })

  it('includes context around a changed line in the middle', () => {
    const patch = buildUnifiedDiff('src/a.ts', 'a\nb\nc\nd\ne', 'a\nb\nX\nd\ne')
    expect(patch).toBe(
      [
        '--- src/a.ts',
        '+++ src/a.ts',
        '@@ -1,5 +1,5 @@',
        ' a',
        ' b',
        '-c',
        '+X',
        ' d',
        ' e',
        '',
      ].join('\n'),
    )
  })

  it('limits context to three lines on each side', () => {
    const before = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj'
    const after = 'a\nb\nc\nd\nX\nf\ng\nh\ni\nj'
    const patch = buildUnifiedDiff('src/a.ts', before, after)
    expect(patch).toContain('@@ -2,7 +2,7 @@')
    expect(patch).toContain(' d')
    expect(patch).toContain('-e')
    expect(patch).toContain('+X')
    expect(patch).toContain(' f')
    expect(patch).not.toContain(' a\n')
  })

  it('returns an empty diff when nothing changed', () => {
    expect(buildUnifiedDiff('src/a.ts', 'same', 'same')).toBe('')
  })
})

describe('unifiedDiffStats', () => {
  it('counts added and removed lines without the file headers', () => {
    expect(unifiedDiffStats(PATCH)).toEqual({ added: 2, removed: 1 })
  })
})

describe('changedLineNumbers', () => {
  it('marks every line of a new file', () => {
    expect(changedLineNumbers('a\nb\nc', '')).toEqual([1, 2, 3])
  })

  it('marks a changed line', () => {
    expect(changedLineNumbers('a\nB\nc', 'a\nb\nc')).toEqual([2])
  })

  it('marks an appended line', () => {
    expect(changedLineNumbers('a\nb\nc', 'a\nb')).toEqual([3])
  })

  it('tracks partially typed content', () => {
    expect(changedLineNumbers('a\nBI\nc', 'a\nb\nc')).toEqual([2])
  })

  it('returns nothing when the content has not changed yet', () => {
    expect(changedLineNumbers('a\nb\nc', 'a\nb\nc')).toEqual([])
    expect(changedLineNumbers('', '')).toEqual([])
  })
})
