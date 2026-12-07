import { describe, expect, it } from 'vitest'
import { parseGenericSession } from '../adapters/generic'
import { MAX_NOTE_TEXT_LENGTH } from '../notes/notes'

describe('универсальный адаптер и заметки', () => {
  it('читает валидные notes из session.v1', () => {
    const session = parseGenericSession({
      id: 'demo',
      source: 'generic',
      title: 'Demo',
      events: [{ kind: 'user_message', id: 'e1', ts: 1, text: 'привет' }],
      notes: [
        {
          id: 'n1',
          target: { kind: 'step', eventId: 'e1' },
          text: 'заметка',
          createdAt: 1,
          updatedAt: 2,
        },
      ],
    })

    expect(session.notes).toEqual([
      {
        id: 'n1',
        target: { kind: 'step', eventId: 'e1' },
        text: 'заметка',
        createdAt: 1,
        updatedAt: 2,
      },
    ])
  })

  it('пропускает битые записи и обрезает длинный текст', () => {
    const session = parseGenericSession({
      events: [],
      notes: [
        { id: 'bad', target: { kind: 'step', eventId: '' }, text: 'x' },
        { id: 'bad-change', target: { kind: 'change', eventId: 'e1', path: '' }, text: 'x' },
        {
          id: 'long',
          target: { kind: 'step', eventId: 'e1' },
          text: 'я'.repeat(MAX_NOTE_TEXT_LENGTH + 20),
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    })

    expect(session.notes).toHaveLength(1)
    expect(session.notes?.[0]?.text).toHaveLength(MAX_NOTE_TEXT_LENGTH)
  })

  it('не добавляет notes, если поля нет или оно не массив', () => {
    expect(parseGenericSession({ events: [] }).notes).toBeUndefined()
    expect(
      parseGenericSession({ events: [], notes: { id: 'n1' } as unknown }).notes,
    ).toBeUndefined()
  })
})