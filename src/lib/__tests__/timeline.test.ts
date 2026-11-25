import { describe, expect, it } from 'vitest'
import { activate, advance, moveCurrent, moveRetro, seekTo, type TimelineCursors } from '../timeline'

const TOTAL = 1000

function cursors(current: number, retro: number): TimelineCursors {
  return { current, retro }
}

describe('timeline cursors', () => {
  it('pushes the retrospective cursor right while both are at the same point', () => {
    expect(moveCurrent(cursors(200, 200), 500, TOTAL)).toEqual({ current: 500, retro: 500 })
  })

  it('leaves a lagging retrospective cursor in place when moving current right', () => {
    expect(moveCurrent(cursors(600, 200), 800, TOTAL)).toEqual({ current: 800, retro: 200 })
  })

  it('does not move the retrospective cursor until current touches it on the left', () => {
    expect(moveCurrent(cursors(600, 200), 400, TOTAL)).toEqual({ current: 400, retro: 200 })
    expect(moveCurrent(cursors(600, 200), 200, TOTAL)).toEqual({ current: 200, retro: 200 })
    expect(moveCurrent(cursors(600, 200), 100, TOTAL)).toEqual({ current: 100, retro: 100 })
  })

  it('clamps the retrospective scrubber to the current frontier', () => {
    expect(moveRetro(cursors(500, 100), 700, TOTAL)).toEqual({ current: 500, retro: 500 })
    expect(moveRetro(cursors(500, 100), 300, TOTAL)).toEqual({ current: 500, retro: 300 })
  })

  it('activates a step without hiding blocks that were already shown', () => {
    expect(activate(cursors(800, 800), 200, TOTAL)).toEqual({ current: 800, retro: 200 })
    expect(activate(cursors(800, 200), 900, TOTAL)).toEqual({ current: 900, retro: 900 })
  })

  it('advances retro first and drags current only after catching up', () => {
    expect(advance(cursors(800, 200), 500, TOTAL)).toEqual({ current: 800, retro: 500 })
    expect(advance(cursors(800, 500), 900, TOTAL)).toEqual({ current: 900, retro: 900 })
  })

  it('moves both cursors to the selected step', () => {
    expect(seekTo(400, TOTAL)).toEqual({ current: 400, retro: 400 })
    expect(seekTo(TOTAL + 100, TOTAL)).toEqual({ current: TOTAL, retro: TOTAL })
  })

  it('clamps values to the replay length', () => {
    expect(moveCurrent(cursors(0, 0), TOTAL + 500, TOTAL)).toEqual({
      current: TOTAL,
      retro: TOTAL,
    })
    expect(moveCurrent(cursors(300, 300), -50, TOTAL)).toEqual({ current: 0, retro: 0 })
    expect(moveRetro(cursors(300, 300), -50, TOTAL)).toEqual({ current: 300, retro: 0 })
  })
})
