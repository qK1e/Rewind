import { describe, expect, it } from 'vitest'
import {
  createWriteReveal,
  MAX_WRITE_CHUNKS,
  writeRevealChunk,
  writeRevealContent,
  WRITE_CHUNK_THRESHOLD,
} from '../engine/typing'

function bigFile(lines: number): string {
  return Array.from({ length: lines }, (_, index) => `line ${index}`).join('\n')
}

describe('createWriteReveal', () => {
  it('does not chunk short writes', () => {
    expect(createWriteReveal('', 'x'.repeat(WRITE_CHUNK_THRESHOLD))).toBeNull()
    expect(createWriteReveal('before', 'before and after')).toBeNull()
  })

  it('builds a deterministic bounded plan for a large write', () => {
    const after = bigFile(2000)
    const plan = createWriteReveal('', after)

    expect(plan).not.toBeNull()
    if (!plan) return

    expect(plan.chunkCount).toBeLessThanOrEqual(MAX_WRITE_CHUNKS)
    expect(plan.chunkCount).toBeGreaterThan(0)
    expect(plan.chunkChars * plan.chunkCount).toBeGreaterThanOrEqual(after.length)
    expect(createWriteReveal('', after)).toEqual(plan)
  })

  it('preserves the untouched prefix and suffix', () => {
    const before = `header\n${'old '.repeat(2000)}`
    const after = `header\n${'new '.repeat(2000)}`
    const plan = createWriteReveal(before, after)

    expect(plan).not.toBeNull()
    if (!plan) return

    const start = writeRevealContent(plan, 0)
    expect(start.content).toBe(before)
    expect(start.revealed).toBe(0)
    expect(start.complete).toBe(false)

    const end = writeRevealContent(plan, plan.chunkCount)
    expect(end.content).toBe(after)
    expect(end.complete).toBe(true)
  })
})

describe('writeRevealChunk', () => {
  it('starts empty and ends complete', () => {
    const plan = createWriteReveal('', bigFile(2000))
    if (!plan) throw new Error('expected a chunked plan')

    expect(writeRevealChunk(plan, 0)).toBe(0)
    expect(writeRevealChunk(plan, -1)).toBe(0)
    expect(writeRevealChunk(plan, 1)).toBe(plan.chunkCount)
    expect(writeRevealChunk(plan, 2)).toBe(plan.chunkCount)
    expect(writeRevealChunk(plan, 0.5)).toBe(Math.round(plan.chunkCount / 2))
  })

  it('stays inside the same chunk between neighbouring boundaries', () => {
    const plan = createWriteReveal('', bigFile(2000))
    if (!plan) throw new Error('expected a chunked plan')

    const step = 1 / plan.chunkCount
    const first = writeRevealChunk(plan, step * 10 + step * 0.1)
    const second = writeRevealChunk(plan, step * 10 + step * 0.4)
    expect(first).toBe(second)
  })

  it('reaches the last chunk just before the step end', () => {
    const plan = createWriteReveal('', bigFile(2000))
    if (!plan) throw new Error('expected a chunked plan')

    expect(writeRevealChunk(plan, 1 - 1e-6)).toBe(plan.chunkCount)
  })
})

describe('writeRevealContent', () => {
  it('grows monotonically up to the full file', () => {
    const after = bigFile(2000)
    const plan = createWriteReveal('', after)
    if (!plan) throw new Error('expected a chunked plan')

    let previous = ''
    for (let chunk = 0; chunk <= plan.chunkCount; chunk += 1) {
      const slice = writeRevealContent(plan, chunk)
      expect(slice.content.startsWith(previous)).toBe(true)
      expect(after.startsWith(slice.content)).toBe(true)
      previous = slice.content
    }
    expect(previous).toBe(after)
  })

  it('returns the same content for the same chunk', () => {
    const plan = createWriteReveal('', bigFile(2000))
    if (!plan) throw new Error('expected a chunked plan')

    expect(writeRevealContent(plan, 7)).toEqual(writeRevealContent(plan, 7))
  })
})
