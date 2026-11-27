import { describe, expect, it } from 'vitest'
import { windowRange } from '../windowRange'

const ESTIMATE = 20

describe('windowRange', () => {
  it('returns an empty window for an empty list', () => {
    expect(
      windowRange({ count: 0, scrollTop: 0, viewport: 100, estimate: ESTIMATE }),
    ).toEqual({ start: 0, end: 0, offsetTop: 0, offsetBottom: 0 })
  })

  it('renders every row when all rows fit into the viewport', () => {
    expect(
      windowRange({ count: 3, scrollTop: 0, viewport: 100, estimate: ESTIMATE }),
    ).toEqual({ start: 0, end: 3, offsetTop: 0, offsetBottom: 0 })
  })

  it('uses measured heights for a partially measured list', () => {
    const measured = new Map<number, number>([
      [0, 50],
      [1, 30],
    ])

    expect(
      windowRange({
        count: 5,
        scrollTop: 0,
        viewport: 60,
        estimate: ESTIMATE,
        measured,
      }),
    ).toEqual({ start: 0, end: 2, offsetTop: 0, offsetBottom: 60 })
  })

  it('moves the window into the middle of the list', () => {
    expect(
      windowRange({ count: 10, scrollTop: 100, viewport: 100, estimate: ESTIMATE }),
    ).toEqual({ start: 5, end: 10, offsetTop: 100, offsetBottom: 0 })
  })

  it('clamps scrolling past the end to the last row', () => {
    expect(
      windowRange({ count: 10, scrollTop: 500, viewport: 100, estimate: ESTIMATE }),
    ).toEqual({ start: 5, end: 10, offsetTop: 100, offsetBottom: 0 })
  })

  it('keeps overscan inside the list bounds', () => {
    expect(
      windowRange({
        count: 20,
        scrollTop: 100,
        viewport: 100,
        estimate: ESTIMATE,
        overscan: 2,
      }),
    ).toEqual({ start: 3, end: 12, offsetTop: 60, offsetBottom: 160 })

    expect(
      windowRange({
        count: 20,
        scrollTop: 0,
        viewport: 100,
        estimate: ESTIMATE,
        overscan: 2,
      }),
    ).toEqual({ start: 0, end: 7, offsetTop: 0, offsetBottom: 260 })

    expect(
      windowRange({
        count: 20,
        scrollTop: 500,
        viewport: 100,
        estimate: ESTIMATE,
        overscan: 2,
      }),
    ).toEqual({ start: 13, end: 20, offsetTop: 260, offsetBottom: 0 })
  })

  it('supports an estimate function', () => {
    const estimate = (index: number) => (index === 0 ? 40 : 20)

    expect(
      windowRange({ count: 4, scrollTop: 0, viewport: 50, estimate }),
    ).toEqual({ start: 0, end: 2, offsetTop: 0, offsetBottom: 40 })
  })
})
