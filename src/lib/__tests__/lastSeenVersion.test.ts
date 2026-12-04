import { describe, expect, it } from 'vitest'
import type { ChangelogEntry } from '../changelog'
import {
  LAST_SEEN_VERSION_KEY,
  planWhatsNew,
  type VersionStorage,
} from '../lastSeenVersion'

class MemoryStorage implements VersionStorage {
  readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

function entry(version: string): ChangelogEntry {
  return {
    version,
    date: '2026-12-02',
    categories: [{ title: 'Added', items: [`Изменения ${version}.`] }],
    loose: [],
  }
}

const entries = [
  entry('Unreleased'),
  entry('1.2.0'),
  entry('1.1.0'),
  entry('1.0.0'),
]

describe('planWhatsNew', () => {
  it('shows only the current version on a first run and remembers it', () => {
    const storage = new MemoryStorage()

    const plan = planWhatsNew(entries, '1.2.0', storage)

    expect(plan.previous).toBeNull()
    expect(plan.entries.map((item) => item.version)).toEqual(['1.2.0'])
    expect(storage.getItem(LAST_SEEN_VERSION_KEY)).toBe('1.2.0')
  })

  it('shows all versions skipped since the last visit', () => {
    const storage = new MemoryStorage()
    storage.setItem(LAST_SEEN_VERSION_KEY, '1.0.0')

    const plan = planWhatsNew(entries, '1.2.0', storage)

    expect(plan.previous).toBe('1.0.0')
    expect(plan.entries.map((item) => item.version)).toEqual(['1.2.0', '1.1.0'])
  })

  it('shows nothing when the version did not change', () => {
    const storage = new MemoryStorage()
    storage.setItem(LAST_SEEN_VERSION_KEY, '1.2.0')

    const plan = planWhatsNew(entries, '1.2.0', storage)

    expect(plan.entries).toEqual([])
    expect(storage.getItem(LAST_SEEN_VERSION_KEY)).toBe('1.2.0')
  })

  it('treats a corrupted value as a first run', () => {
    const storage = new MemoryStorage()
    storage.setItem(LAST_SEEN_VERSION_KEY, 'not-a-version')

    const plan = planWhatsNew(entries, '1.2.0', storage)

    expect(plan.previous).toBeNull()
    expect(plan.entries.map((item) => item.version)).toEqual(['1.2.0'])
  })

  it('shows nothing and still remembers a version without changelog entry', () => {
    const storage = new MemoryStorage()

    const plan = planWhatsNew(entries, '2.0.0', storage)

    expect(plan.entries).toEqual([])
    expect(storage.getItem(LAST_SEEN_VERSION_KEY)).toBe('2.0.0')
  })

  it('survives unavailable storage', () => {
    const storage: VersionStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }

    expect(planWhatsNew(entries, '1.2.0', storage).entries.map((item) => item.version)).toEqual([
      '1.2.0',
    ])
  })

  it('does not show older versions after a downgrade', () => {
    const storage = new MemoryStorage()
    storage.setItem(LAST_SEEN_VERSION_KEY, '1.2.0')

    expect(planWhatsNew(entries, '1.0.0', storage).entries).toEqual([])
  })
})
