import { describe, expect, it } from 'vitest'
import { VirtualFs, applyEdit, normalizePath } from '../engine/virtualFs'
import { textPatch, typedContent } from '../engine/typing'

describe('applyEdit', () => {
  it('replaces the first occurrence', () => {
    expect(applyEdit('a a a', 'a', 'b', false)).toEqual({ after: 'b a a', ok: true })
  })

  it('replaces all occurrences when requested', () => {
    expect(applyEdit('a a a', 'a', 'b', true)).toEqual({ after: 'b b b', ok: true })
  })

  it('fails when the old string is missing', () => {
    expect(applyEdit('abc', 'zzz', 'x', false)).toEqual({ after: 'abc', ok: false })
  })
})

describe('VirtualFs', () => {
  it('tracks create, modify and conflict mutations', () => {
    const fs = new VirtualFs()

    const created = fs.apply({ name: 'write_file', path: './src/a.ts', content: 'one' })
    expect(created).toMatchObject({ path: 'src/a.ts', kind: 'create', conflict: false })

    const modified = fs.apply({
      name: 'edit_file',
      path: 'src/a.ts',
      oldString: 'one',
      newString: 'two',
      replaceAll: false,
    })
    expect(modified).toMatchObject({ kind: 'modify', before: 'one', after: 'two' })

    const conflict = fs.apply({
      name: 'edit_file',
      path: 'missing.ts',
      oldString: 'x',
      newString: 'y',
      replaceAll: false,
    })
    expect(conflict).toMatchObject({ kind: 'conflict', conflict: true })
    expect(fs.list()).toEqual(['src/a.ts'])
  })

  it('seeds a file only when it is still unknown', () => {
    const fs = new VirtualFs()
    expect(fs.seed('a.ts', 'one')).toEqual({ path: 'a.ts', content: 'one' })
    expect(fs.seed('a.ts', 'two')).toBeNull()
    expect(fs.get('a.ts')).toBe('one')
  })
})

describe('normalizePath', () => {
  it('unifies separators', () => {
    expect(normalizePath('.\\src\\a.ts')).toBe('src/a.ts')
  })
})

describe('typedContent', () => {
  it('reveals a new file progressively', () => {
    expect(typedContent('', 'abcdef', 0)).toBe('')
    expect(typedContent('', 'abcdef', 0.5)).toBe('abc')
    expect(typedContent('', 'abcdef', 1)).toBe('abcdef')
  })

  it('keeps unchanged context around an edit', () => {
    const result = typedContent('hello world', 'hello brave world', 1)
    expect(result).toBe('hello brave world')
    expect(typedContent('hello world', 'hello brave world', 0)).toBe('hello world')
  })
})

describe('textPatch', () => {
  it('reduces changes to the inserted middle', () => {
    expect(textPatch('hello world', 'hello brave world')).toEqual({
      from: 6,
      to: 6,
      insert: 'brave ',
    })
  })

  it('handles full replacement', () => {
    expect(textPatch('abc', 'xyz')).toEqual({ from: 0, to: 3, insert: 'xyz' })
  })
})
