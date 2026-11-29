import { describe, expect, it } from 'vitest'
import {
  FAVORITES_STORAGE_KEY,
  readFavorites,
  toggleFavorite,
  writeFavorites,
  type FavoritesStorage,
} from '../favorites'

class MemoryStorage implements FavoritesStorage {
  values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

const throwingStorage: FavoritesStorage = {
  getItem() {
    throw new Error('storage unavailable')
  },
  setItem() {
    throw new Error('storage unavailable')
  },
}

describe('favorites', () => {
  it('reads an empty set when nothing is stored', () => {
    expect(readFavorites(new MemoryStorage())).toEqual(new Set())
    expect(readFavorites(null)).toEqual(new Set())
  })

  it('reads saved source:id keys under the versioned storage key', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      FAVORITES_STORAGE_KEY,
      JSON.stringify(['opencode:one', 'codex:two']),
    )

    expect(FAVORITES_STORAGE_KEY).toBe('rewind.favorites.v1')
    expect(readFavorites(storage)).toEqual(
      new Set(['opencode:one', 'codex:two']),
    )
  })

  it('ignores corrupted values and non-string entries', () => {
    const storage = new MemoryStorage()
    storage.setItem(FAVORITES_STORAGE_KEY, '{not json')
    expect(readFavorites(storage)).toEqual(new Set())

    storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({ a: 1 }))
    expect(readFavorites(storage)).toEqual(new Set())

    storage.setItem(
      FAVORITES_STORAGE_KEY,
      JSON.stringify(['opencode:one', 42, null, '', 'codex:two']),
    )
    expect(readFavorites(storage)).toEqual(
      new Set(['opencode:one', 'codex:two']),
    )
  })

  it('writes a sorted list that round-trips', () => {
    const storage = new MemoryStorage()
    writeFavorites(new Set(['codex:two', 'opencode:one']), storage)

    expect(storage.getItem(FAVORITES_STORAGE_KEY)).toBe(
      JSON.stringify(['codex:two', 'opencode:one']),
    )
    expect(readFavorites(storage)).toEqual(
      new Set(['codex:two', 'opencode:one']),
    )
  })

  it('survives an unavailable or throwing storage', () => {
    expect(() => writeFavorites(new Set(['opencode:one']), null)).not.toThrow()
    expect(() => writeFavorites(new Set(['opencode:one']), throwingStorage)).not
      .toThrow()
    expect(readFavorites(throwingStorage)).toEqual(new Set())
  })

  it('toggles a favorite without mutating the previous set', () => {
    const original = new Set(['opencode:one'])
    const added = toggleFavorite(original, 'codex:two')
    expect(added).toEqual(new Set(['opencode:one', 'codex:two']))
    expect(original).toEqual(new Set(['opencode:one']))

    const removed = toggleFavorite(added, 'opencode:one')
    expect(removed).toEqual(new Set(['codex:two']))
  })
})
