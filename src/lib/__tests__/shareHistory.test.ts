import { describe, expect, it } from 'vitest'
import {
  SHARE_HISTORY_KEY,
  SHARE_HISTORY_LIMIT,
  addShareLink,
  cleanShareLinks,
  loadShareLinks,
  removeShareLink,
  type ShareLinkRecord,
} from '../shareHistory'

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

const NOW = Date.parse('2026-12-02T00:00:00.000Z')

function record(overrides: Partial<ShareLinkRecord> = {}): ShareLinkRecord {
  return {
    id: 'a'.repeat(22),
    url: `https://share.example/s/${'a'.repeat(22)}`,
    expiresAt: '2026-12-09T00:00:00.000Z',
    deleteToken: 'b'.repeat(43),
    title: 'Demo',
    createdAt: NOW,
    ...overrides,
  }
}

describe('история ссылок', () => {
  it('сохраняет ссылку и читает её после перезапуска', () => {
    const storage = new MemoryStorage()
    addShareLink(record(), storage, NOW)

    const links = loadShareLinks(storage, NOW)
    expect(links).toHaveLength(1)
    expect(links[0]).toEqual(record())
  })

  it('ограничивает историю двадцатью записями и сортирует по времени', () => {
    const storage = new MemoryStorage()
    for (let index = 0; index < SHARE_HISTORY_LIMIT + 5; index += 1) {
      const id = String(index).padStart(22, 'x')
      addShareLink(record({ id, createdAt: NOW + index }), storage, NOW)
    }

    const links = loadShareLinks(storage, NOW)
    expect(links).toHaveLength(SHARE_HISTORY_LIMIT)
    expect(links[0]?.createdAt).toBe(NOW + SHARE_HISTORY_LIMIT + 4)
  })

  it('удаляет истёкшие записи при чтении', () => {
    const storage = new MemoryStorage()
    addShareLink(record({ expiresAt: '2026-12-01T00:00:00.000Z' }), storage, NOW)
    addShareLink(record({ id: 'b'.repeat(22), expiresAt: '2026-12-10T00:00:00.000Z' }), storage, NOW)

    const links = loadShareLinks(storage, NOW)
    expect(links).toHaveLength(1)
    const raw = JSON.parse(storage.getItem(SHARE_HISTORY_KEY) as string) as unknown[]
    expect(raw).toHaveLength(1)
  })

  it('не дублирует ссылку с тем же id', () => {
    const storage = new MemoryStorage()
    addShareLink(record({ title: 'Старое' }), storage, NOW)
    addShareLink(record({ title: 'Новое' }), storage, NOW)

    const links = loadShareLinks(storage, NOW)
    expect(links).toHaveLength(1)
    expect(links[0]?.title).toBe('Новое')
  })

  it('удаляет запись по id', () => {
    const storage = new MemoryStorage()
    addShareLink(record(), storage, NOW)
    const links = removeShareLink(record().id, storage, NOW)

    expect(links).toEqual([])
    expect(loadShareLinks(storage, NOW)).toEqual([])
  })

  it('не сохраняет токен доступа из посторонних полей', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      SHARE_HISTORY_KEY,
      JSON.stringify([{ ...record(), uploadToken: 'upload-secret' }]),
    )

    const links = loadShareLinks(storage, NOW)
    expect(links).toHaveLength(1)
    expect(JSON.stringify(links)).not.toContain('upload-secret')
    expect(storage.getItem(SHARE_HISTORY_KEY)).not.toContain('upload-secret')
  })

  it('очищает повреждённое хранилище', () => {
    const storage = new MemoryStorage()
    storage.setItem(SHARE_HISTORY_KEY, '{not json')

    expect(loadShareLinks(storage, NOW)).toEqual([])
    expect(storage.getItem(SHARE_HISTORY_KEY)).toBe('[]')
  })

  it('чистит истёкшие и повторные записи без обращения к storage', () => {
    const links = cleanShareLinks(
      [
        record({ id: 'old', expiresAt: '2026-12-01T00:00:00.000Z' }),
        record({ id: 'dup', createdAt: NOW }),
        record({ id: 'dup', createdAt: NOW + 1, title: 'Newer' }),
      ],
      NOW,
    )
    expect(links).toHaveLength(1)
    expect(links[0]?.title).toBe('Newer')
  })
})
