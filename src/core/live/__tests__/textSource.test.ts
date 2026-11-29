import { describe, expect, it } from 'vitest'
import type { LiveTransport } from '../transport'
import { CodexLiveSource, TextFileLiveSource } from '../textSource'
import { LiveSourceError } from '../types'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class FakeFiles {
  private contents = new Map<string, { text: string; mtime: number }>()

  constructor(initial: Record<string, string> = {}) {
    for (const [path, text] of Object.entries(initial)) {
      this.contents.set(path, { text, mtime: 1 })
    }
  }

  write(path: string, text: string): void {
    const file = this.contents.get(path)
    this.contents.set(path, { text, mtime: (file?.mtime ?? 0) + 1 })
  }

  append(path: string, text: string): void {
    const file = this.contents.get(path)
    this.write(path, `${file?.text ?? ''}${text}`)
  }

  missing = 'source-unavailable: file not found'

  readonly transport: LiveTransport = {
    probeFile: async (path) => {
      const file = this.contents.get(path)
      if (!file) throw new Error(this.missing)
      return { size: encoder.encode(file.text).length, mtimeMs: file.mtime }
    },
    readTail: async (path, offset) => {
      const file = this.contents.get(path)
      if (!file) throw new Error(this.missing)
      const bytes = encoder.encode(file.text)
      if (offset > bytes.length) {
        throw new Error(`source-rewritten: ${path} shrank`)
      }
      let end = 0
      for (let index = bytes.length - 1; index >= 0; index -= 1) {
        if (bytes[index] === 10) {
          end = index + 1
          break
        }
      }
      return {
        text: decoder.decode(bytes.slice(offset, end)),
        offset: offset + (end - offset),
        eof: true,
      }
    },
    opencodeVersion: async () => {
      throw new Error('not supported')
    },
    opencodeSince: async () => {
      throw new Error('not supported')
    },
    loadOpencode: async () => {
      throw new Error('not supported')
    },
    snapshotDeltas: async () => ({ steps: [] }),
  }
}

describe('TextFileLiveSource', () => {
  it('reads only complete lines and delivers the incomplete tail after completion', async () => {
    const files = new FakeFiles({ 'session.jsonl': '{"a":1}\n{"b"' })
    const source = new TextFileLiveSource('session.jsonl', files.transport)

    const request = await source.initialRequest()
    expect(request).toMatchObject({
      kind: 'text',
      source: 'claude',
      fileName: 'session.jsonl',
      text: '{"a":1}\n',
    })

    const version = await source.probe()
    files.append('session.jsonl', ':2}\n')
    const next = await source.probe()
    expect(next.kind).toBe('text')
    expect(next.fingerprint).not.toBe(version.fingerprint)

    const update = await source.readUpdate(next)
    expect(update).toMatchObject({
      kind: 'text',
      full: false,
      files: [{ fileName: 'session.jsonl', text: '{"b":2}\n' }],
    })

    const empty = await source.readUpdate(await source.probe())
    expect(empty.kind).toBe('text')
    if (empty.kind === 'text') expect(empty.files).toEqual([])
  })

  it('reports a rewritten file with a typed error', async () => {
    const files = new FakeFiles({ 'session.jsonl': '{"a":1}\n{"b":2}\n' })
    const source = new TextFileLiveSource('session.jsonl', files.transport)
    await source.initialRequest()

    files.write('session.jsonl', '{"a"')
    const version = await source.probe()
    const error = await source.readUpdate(version).then(
      () => null,
      (cause: unknown) => cause,
    )
    expect(error).toBeInstanceOf(LiveSourceError)
    expect((error as LiveSourceError).kind).toBe('source-rewritten')
  })

  it('reports a missing file as source-unavailable', async () => {
    const files = new FakeFiles()
    const source = new TextFileLiveSource('missing.jsonl', files.transport)
    const error = await source.probe().then(
      () => null,
      (cause: unknown) => cause,
    )
    expect(error).toBeInstanceOf(LiveSourceError)
    expect((error as LiveSourceError).kind).toBe('source-unavailable')
  })
})

describe('CodexLiveSource', () => {
  it('tracks the root rollout and known subagent files without duplicates', async () => {
    const files = new FakeFiles({
      'root.jsonl': '{"type":"meta"}\n',
      'child.jsonl': '{"type":"child"}\n',
    })
    const source = new CodexLiveSource('root.jsonl', ['child.jsonl'], files.transport)

    const request = await source.initialRequest()
    expect(request.kind).toBe('text')
    if (request.kind === 'text') {
      expect(request.fileName).toBe('root.jsonl')
      expect(request.text).toBe('{"type":"meta"}\n')
      expect(request.children).toEqual([
        { fileName: 'child.jsonl', text: '{"type":"child"}\n' },
      ])
    }

    files.append('root.jsonl', '{"type":"new"}\n')
    files.append('child.jsonl', '{"type":"child-2"}\n')
    const version = await source.probe()
    const update = await source.readUpdate(version)
    expect(update.kind).toBe('text')
    if (update.kind === 'text') {
      expect(update.full).toBe(false)
      expect(update.files).toEqual([
        { fileName: 'root.jsonl', text: '{"type":"new"}\n' },
        { fileName: 'child.jsonl', text: '{"type":"child-2"}\n' },
      ])
    }

    const repeated = await source.readUpdate(await source.probe())
    expect(repeated.kind).toBe('text')
    if (repeated.kind === 'text') expect(repeated.files).toEqual([])
  })
})