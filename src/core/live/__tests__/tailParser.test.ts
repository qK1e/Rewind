import { describe, expect, it } from 'vitest'
import { JsonlTailParser } from '../tailParser'

describe('JsonlTailParser', () => {
  it('parses only complete lines and keeps the incomplete tail', () => {
    const parser = new JsonlTailParser()
    expect(parser.push('{"a":1}\n{"b":')).toEqual([{ a: 1 }])
    expect(parser.pending()).toBe('{"b":')

    expect(parser.push('2}\n{"c":3}\n')).toEqual([{ b: 2 }, { c: 3 }])
    expect(parser.pending()).toBe('')
  })

  it('handles several lines in one chunk and an empty tail', () => {
    const parser = new JsonlTailParser()
    expect(parser.push('one\ntwo\n')).toEqual([])
    expect(parser.push('')).toEqual([])
    expect(parser.pending()).toBe('')
  })

  it('ignores broken complete lines but keeps later valid records', () => {
    const parser = new JsonlTailParser()
    expect(parser.push('{broken}\n{"ok":true}\n')).toEqual([{ ok: true }])
  })

  it('supports CRLF line endings', () => {
    const parser = new JsonlTailParser()
    expect(parser.push('{"a":1}\r\n{"b":2}\r')).toEqual([{ a: 1 }])
    expect(parser.push('\n')).toEqual([{ b: 2 }])
  })
})