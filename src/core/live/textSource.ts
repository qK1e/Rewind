import type { PrepareRequest } from '../pipeline/protocol'
import { tauriLiveTransport, type LiveTransport } from './transport'
import {
  LiveSourceError,
  type LivePollData,
  type LiveSessionSource,
  type LiveVersion,
} from './types'

function fileFingerprint(path: string, size: number, mtimeMs: number): string {
  return `${path}|${size}:${mtimeMs}`
}

async function guard<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (cause) {
    throw LiveSourceError.from(cause)
  }
}

/** JSONL-источник Claude Code: один append-only файл. */
export class TextFileLiveSource implements LiveSessionSource {
  readonly source = 'claude' as const
  private offset = 0
  private readonly fileName: string
  private readonly transport: LiveTransport

  constructor(fileName: string, transport: LiveTransport = tauriLiveTransport) {
    this.fileName = fileName
    this.transport = transport
  }

  async probe(): Promise<LiveVersion> {
    const file = await guard(() => this.transport.probeFile(this.fileName))
    return {
      kind: 'text',
      fingerprint: `${file.size}:${file.mtimeMs}`,
      file,
    }
  }

  async initialRequest(): Promise<PrepareRequest> {
    const chunk = await guard(() => this.transport.readTail(this.fileName, 0))
    this.offset = chunk.offset
    return {
      kind: 'text',
      source: 'claude',
      fileName: this.fileName,
      text: chunk.text,
    }
  }

  async readUpdate(version: LiveVersion): Promise<LivePollData> {
    if (version.kind !== 'text') {
      throw new LiveSourceError('read-failed', 'live version does not belong to a text source')
    }
    if (version.file.size < this.offset) {
      throw new LiveSourceError(
        'source-rewritten',
        `файл ${this.fileName} уменьшился: ${version.file.size} < ${this.offset}`,
      )
    }

    const chunk = await guard(() => this.transport.readTail(this.fileName, this.offset))
    this.offset = chunk.offset
    return {
      kind: 'text',
      source: 'claude',
      full: false,
      files: chunk.text ? [{ fileName: this.fileName, text: chunk.text }] : [],
    }
  }

  close(): void {
    this.offset = 0
  }
}

export interface CodexLiveSourceOptions {
  rootPath: string
  childPaths?: string[]
  transport?: LiveTransport
}

/** Составной источник Codex: корневой rollout и уже известные rollout-файлы субагентов. */
export class CodexLiveSource implements LiveSessionSource {
  readonly source = 'codex' as const
  private readonly paths: string[]
  private readonly rootPath: string
  private readonly offsets = new Map<string, number>()
  private readonly transport: LiveTransport

  constructor(rootPath: string, childPaths: string[] = [], transport: LiveTransport = tauriLiveTransport) {
    this.rootPath = rootPath
    this.transport = transport
    this.paths = [rootPath, ...childPaths.filter((path) => path !== rootPath)]
  }

  async probe(): Promise<LiveVersion> {
    const files = await guard(async () => {
      const entries = await Promise.all(
        this.paths.map(async (path) => {
          const file = await this.transport.probeFile(path)
          return [path, file] as const
        }),
      )
      return Object.fromEntries(entries)
    })

    return {
      kind: 'codex',
      fingerprint: this.paths
        .map((path) => fileFingerprint(path, files[path].size, files[path].mtimeMs))
        .join(';'),
      files,
    }
  }

  async initialRequest(): Promise<PrepareRequest> {
    const texts = await guard(async () => {
      const entries = await Promise.all(
        this.paths.map(async (path) => {
          const chunk = await this.transport.readTail(path, 0)
          return [path, chunk] as const
        }),
      )
      return entries
    })

    for (const [path, chunk] of texts) this.offsets.set(path, chunk.offset)
    const root = texts.find(([path]) => path === this.rootPath)
    return {
      kind: 'text',
      source: 'codex',
      fileName: this.rootPath,
      text: root ? root[1].text : '',
      children: texts
        .filter(([path]) => path !== this.rootPath)
        .map(([fileName, chunk]) => ({ fileName, text: chunk.text })),
    }
  }

  async readUpdate(version: LiveVersion): Promise<LivePollData> {
    if (version.kind !== 'codex') {
      throw new LiveSourceError('read-failed', 'live version does not belong to a codex source')
    }

    const files = await guard(async () => {
      const changed: Array<{ fileName: string; text: string }> = []
      for (const path of this.paths) {
        const offset = this.offsets.get(path) ?? 0
        if (version.files[path].size < offset) {
          throw new LiveSourceError(
            'source-rewritten',
            `файл ${path} уменьшился: ${version.files[path].size} < ${offset}`,
          )
        }
        const chunk = await this.transport.readTail(path, offset)
        this.offsets.set(path, chunk.offset)
        if (chunk.text) changed.push({ fileName: path, text: chunk.text })
      }
      return changed
    })

    return { kind: 'text', source: 'codex', full: false, files }
  }

  close(): void {
    this.offsets.clear()
  }
}