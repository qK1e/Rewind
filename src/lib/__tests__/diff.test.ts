import { describe, expect, it } from 'vitest'
import { diffLineStats } from '../diff'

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
