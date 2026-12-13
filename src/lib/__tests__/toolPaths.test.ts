import { describe, expect, it } from 'vitest'
import type { Session, SessionEvent, ToolCall } from '../../core/model'
import {
  SHORTEN_TOOL_PATHS_KEY,
  detectWorkspace,
  readShortenToolPaths,
  shortenToolPath,
  writeShortenToolPaths,
  type FlagStorage,
} from '../toolPaths'

class MemoryStorage implements FlagStorage {
  readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

function session(partial: Partial<Session> = {}): Session {
  return {
    version: 1,
    source: 'opencode',
    id: 'session-1',
    title: 'Сессия',
    events: [],
    ...partial,
  }
}

function toolEvent(callId: string, tool: ToolCall): SessionEvent {
  return {
    id: callId,
    ts: 0,
    kind: 'tool',
    callId,
    tool,
    status: 'completed',
  }
}

function readEvent(path: string): SessionEvent {
  return toolEvent(path, { name: 'read_file', path })
}

describe('detectWorkspace', () => {
  it('uses an absolute session directory', () => {
    expect(detectWorkspace(session({ directory: 'C:/work/shop' }))).toBe('C:/work/shop')
  })

  it('keeps a POSIX session directory', () => {
    expect(detectWorkspace(session({ directory: '/home/anna/project' }))).toBe(
      '/home/anna/project',
    )
  })

  it('ignores a missing or relative directory and falls back to the common prefix', () => {
    const events = [
      readEvent('C:/work/project/src/a.ts'),
      readEvent('C:/work/project/src/b.ts'),
    ]
    expect(detectWorkspace(session({ events }))).toBe('C:/work/project/src')
    expect(detectWorkspace(session({ directory: 'shop', events }))).toBe(
      'C:/work/project/src',
    )
  })

  it('derives a POSIX common prefix', () => {
    const events = [
      readEvent('/home/anna/project/src/a.ts'),
      readEvent('/home/anna/project/docs/readme.md'),
    ]
    expect(detectWorkspace(session({ events }))).toBe('/home/anna/project')
  })

  it('does not derive a workspace from a single absolute path', () => {
    const events = [readEvent('C:/work/project/src/a.ts')]
    expect(detectWorkspace(session({ events }))).toBeUndefined()
  })

  it('does not derive a workspace from a lone root segment', () => {
    const events = [readEvent('/a.ts'), readEvent('/b.ts')]
    expect(detectWorkspace(session({ events }))).toBeUndefined()
  })

  it('ignores relative paths and empty sessions', () => {
    const events = [readEvent('src/a.ts'), readEvent('src/b.ts')]
    expect(detectWorkspace(session({ events }))).toBeUndefined()
    expect(detectWorkspace(session())).toBeUndefined()
  })
})

describe('shortenToolPath', () => {
  it('makes a path inside the workspace relative', () => {
    expect(shortenToolPath('C:/work/shop/src/cart.ts', 'C:/work/shop')).toBe('src/cart.ts')
  })

  it('reduces a path outside the workspace to the file name', () => {
    expect(shortenToolPath('/home/anna/.config/app/settings.json', '/home/anna/project')).toBe(
      'settings.json',
    )
  })

  it('keeps the path unchanged without a workspace', () => {
    expect(shortenToolPath('C:/work/shop/src/cart.ts')).toBe('C:/work/shop/src/cart.ts')
  })

  it('normalizes slashes of an already relative path', () => {
    expect(shortenToolPath('src\\cart.ts', 'C:/work/shop')).toBe('src/cart.ts')
  })

  it('does not mutate the input path', () => {
    const path = 'C:/work/shop/src/cart.ts'
    shortenToolPath(path, 'C:/work/shop')
    expect(path).toBe('C:/work/shop/src/cart.ts')
  })
})

describe('shorten paths preference', () => {
  it('defaults to enabled', () => {
    expect(readShortenToolPaths(new MemoryStorage())).toBe(true)
  })

  it('persists the disabled choice', () => {
    const storage = new MemoryStorage()
    writeShortenToolPaths(false, storage)
    expect(storage.getItem(SHORTEN_TOOL_PATHS_KEY)).toBe('0')
    expect(readShortenToolPaths(storage)).toBe(false)
  })

  it('treats a corrupted value as enabled', () => {
    const storage = new MemoryStorage()
    storage.setItem(SHORTEN_TOOL_PATHS_KEY, 'garbage')
    expect(readShortenToolPaths(storage)).toBe(true)
  })

  it('survives unavailable storage', () => {
    const storage: FlagStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readShortenToolPaths(storage)).toBe(true)
    expect(() => writeShortenToolPaths(false, storage)).not.toThrow()
  })
})
