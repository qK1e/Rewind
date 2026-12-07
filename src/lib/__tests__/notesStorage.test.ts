import { describe, expect, it } from 'vitest'
import type { Note } from '../../core/model'
import {
  NOTES_STORAGE_PREFIX,
  notesStorageKey,
  readSessionNotes,
  writeSessionNotes,
  type NotesStorage,
} from '../notesStorage'

class MemoryStorage implements NotesStorage {
  readonly data = new Map<string, string>()
  failWrite = false

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    if (this.failWrite) throw new Error('quota')
    this.data.set(key, value)
  }
}

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: 'n1',
    target: { kind: 'step', eventId: 'e1' },
    text: 'заметка',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

const SESSION = { source: 'codex' as const, id: 'rollout.jsonl', directory: 'C:/work/shop' }

describe('notesStorageKey', () => {
  it('строит ключ из источника, идентификатора и директории', () => {
    const key = notesStorageKey(SESSION)
    expect(key.startsWith(`${NOTES_STORAGE_PREFIX}:codex:`)).toBe(true)
    expect(key).toContain(encodeURIComponent('C:/work/shop'))
  })

  it('не смешивает сессии с одинаковым названием в разных проектах', () => {
    expect(notesStorageKey(SESSION)).not.toBe(
      notesStorageKey({ ...SESSION, directory: 'C:/work/other' }),
    )
    expect(notesStorageKey(SESSION)).not.toBe(
      notesStorageKey({ ...SESSION, id: 'other.jsonl' }),
    )
  })
})

describe('readSessionNotes / writeSessionNotes', () => {
  it('сохраняет и читает заметки только своей сессии', () => {
    const storage = new MemoryStorage()
    expect(writeSessionNotes(SESSION, [note()], storage)).toBe(true)
    expect(writeSessionNotes({ ...SESSION, id: 'other' }, [], storage)).toBe(true)

    expect(readSessionNotes(SESSION, storage)).toEqual([note()])
    expect(readSessionNotes({ ...SESSION, id: 'other' }, storage)).toEqual([])
  })

  it('повреждённое значение возвращает пустой список', () => {
    const storage = new MemoryStorage()
    storage.data.set(notesStorageKey(SESSION), '{не json')
    expect(readSessionNotes(SESSION, storage)).toEqual([])
  })

  it('не падает без хранилища и сообщает о неудачной записи', () => {
    expect(readSessionNotes(SESSION, null)).toEqual([])
    expect(writeSessionNotes(SESSION, [note()], null)).toBe(false)

    const storage = new MemoryStorage()
    storage.failWrite = true
    expect(writeSessionNotes(SESSION, [note()], storage)).toBe(false)
  })
})