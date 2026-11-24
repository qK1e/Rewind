import { describe, expect, it } from 'vitest'
import { changedLineNumbers, diffLineStats } from '../diff'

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
