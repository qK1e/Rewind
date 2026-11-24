import { describe, expect, it } from 'vitest'
import { isNearBottom, scrollToBottom, SCROLL_BOTTOM_THRESHOLD } from '../scroll'

describe('isNearBottom', () => {
  it('treats the exact bottom as near', () => {
    expect(isNearBottom({ scrollHeight: 100, scrollTop: 50, clientHeight: 50 })).toBe(true)
  })

  it('treats a distance within the threshold as near', () => {
    expect(isNearBottom({ scrollHeight: 100, scrollTop: 30, clientHeight: 50 })).toBe(true)
    expect(
      isNearBottom({
        scrollHeight: 100,
        scrollTop: 50 - SCROLL_BOTTOM_THRESHOLD,
        clientHeight: 50,
      }),
    ).toBe(true)
  })

  it('treats a distance beyond the threshold as not near', () => {
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 0, clientHeight: 50 })).toBe(false)
    expect(
      isNearBottom({
        scrollHeight: 1000,
        scrollTop: 1000 - 50 - SCROLL_BOTTOM_THRESHOLD - 1,
        clientHeight: 50,
      }),
    ).toBe(false)
  })

  it('treats content shorter than the viewport as near', () => {
    expect(isNearBottom({ scrollHeight: 0, scrollTop: 0, clientHeight: 400 })).toBe(true)
  })

  it('respects a custom threshold', () => {
    expect(isNearBottom({ scrollHeight: 200, scrollTop: 100, clientHeight: 50 }, 10)).toBe(false)
    expect(isNearBottom({ scrollHeight: 200, scrollTop: 100, clientHeight: 50 }, 60)).toBe(true)
  })
})

describe('scrollToBottom', () => {
  it('sets scrollTop to the content height', () => {
    const element = { scrollTop: 0, scrollHeight: 320 }
    scrollToBottom(element as HTMLElement)
    expect(element.scrollTop).toBe(320)
  })
})
