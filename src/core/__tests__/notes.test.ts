import { describe, expect, it } from 'vitest'
import { buildReplay } from '../engine/replay'
import type { Note, Session } from '../model'
import {
  MAX_NOTE_TEXT_LENGTH,
  changeNotes,
  coerceNotes,
  createNote,
  fileNoteCounts,
  mergeNotes,
  normalizeNoteText,
  stepNoteCounts,
  stepNotes,
} from '../notes/notes'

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

describe('coerceNotes', () => {
  it('пропускает битые записи и обрезает текст по лимиту', () => {
    const notes = coerceNotes([
      note({ id: 'ok' }),
      null,
      { id: '', target: { kind: 'step', eventId: 'e1' }, text: 'x' },
      { id: 'no-target', text: 'x' },
      note({ id: 'change', target: { kind: 'change', eventId: 'e1', path: '' } }),
      note({ id: 'long', text: 'a'.repeat(MAX_NOTE_TEXT_LENGTH + 50) }),
    ])

    expect(notes.map((item) => item.id)).toEqual(['ok', 'long'])
    expect(notes[1].text).toHaveLength(MAX_NOTE_TEXT_LENGTH)
  })

  it('схлопывает дубликаты по id в более свежую запись', () => {
    const notes = coerceNotes([
      note({ id: 'same', text: 'старая', updatedAt: 1 }),
      note({ id: 'same', text: 'новая', updatedAt: 5 }),
    ])

    expect(notes).toHaveLength(1)
    expect(notes[0].text).toBe('новая')
  })
})

describe('mergeNotes', () => {
  it('объединяет payload и локальные заметки, побеждает более свежая', () => {
    const merged = mergeNotes(
      [note({ id: 'a', text: 'payload', updatedAt: 2 })],
      [
        note({ id: 'a', text: 'local', updatedAt: 3 }),
        note({ id: 'b', target: { kind: 'change', eventId: 'e2', path: 'src/a.ts' } }),
      ],
    )

    expect(merged.map((item) => item.id)).toEqual(['a', 'b'])
    expect(merged[0].text).toBe('local')
  })
})

describe('createNote', () => {
  it('обрезает пробелы и не создаёт пустую заметку', () => {
    const created = createNote({ kind: 'step', eventId: 'e1' }, '  текст  ', 10)
    expect(created?.text).toBe('текст')
    expect(created?.createdAt).toBe(10)
    expect(created?.updatedAt).toBe(10)
    expect(createNote({ kind: 'step', eventId: 'e1' }, '   ', 10)).toBeNull()
  })

  it('применяет лимит длины', () => {
    const created = createNote(
      { kind: 'step', eventId: 'e1' },
      'a'.repeat(MAX_NOTE_TEXT_LENGTH + 10),
      10,
    )
    expect(created?.text).toHaveLength(MAX_NOTE_TEXT_LENGTH)
    expect(normalizeNoteText(' a ')).toBe('a')
  })
})

describe('выборки заметок', () => {
  const notes: Note[] = [
    note({ id: 's1', target: { kind: 'step', eventId: 'e1' } }),
    note({ id: 's2', target: { kind: 'step', eventId: 'e1' } }),
    note({ id: 'c1', target: { kind: 'change', eventId: 'e1', path: 'src/a.ts' } }),
    note({ id: 'c2', target: { kind: 'change', eventId: 'e2', path: 'src/a.ts' } }),
    note({ id: 'c3', target: { kind: 'change', eventId: 'e2', path: 'src/b.ts' } }),
  ]

  it('различает заметки шага и изменения', () => {
    expect(stepNotes(notes, 'e1').map((item) => item.id)).toEqual(['s1', 's2'])
    expect(changeNotes(notes, 'e1', 'src/a.ts').map((item) => item.id)).toEqual(['c1'])
    expect(changeNotes(notes, 'e1', null)).toEqual([])
  })

  it('агрегирует заметки файла по всем изменениям и по шагам', () => {
    expect([...fileNoteCounts(notes)]).toEqual([
      ['src/a.ts', 2],
      ['src/b.ts', 1],
    ])
    expect([...stepNoteCounts(notes)]).toEqual([
      ['e1', 3],
      ['e2', 2],
    ])
  })
})

describe('заметки и воспроизведение', () => {
  it('не меняют шаги, длительности и итоговое состояние файлов', () => {
    const session: Session = {
      version: 1,
      id: 'demo',
      source: 'generic',
      title: 'Notes demo',
      events: [
        { kind: 'user_message', id: 'e1', ts: 1_000, text: 'привет' },
        {
          kind: 'tool',
          id: 'e2',
          ts: 2_000,
          callId: 'c1',
          status: 'completed',
          tool: { name: 'write_file', path: 'src/a.ts', content: 'export const a = 1\n' },
        },
      ],
    }
    const withNotes: Session = {
      ...session,
      notes: [
        note({ id: 'n1', target: { kind: 'step', eventId: 'e1' } }),
        note({ id: 'n2', target: { kind: 'change', eventId: 'e2', path: 'src/a.ts' } }),
      ],
    }

    const plain = buildReplay(session)
    const annotated = buildReplay(withNotes)

    expect(annotated.steps.map((step) => step.event.id)).toEqual(
      plain.steps.map((step) => step.event.id),
    )
    expect(annotated.steps.map((step) => step.durationMs)).toEqual(
      plain.steps.map((step) => step.durationMs),
    )
    expect(annotated.totalMs).toBe(plain.totalMs)
    expect(annotated.finalFiles.get('src/a.ts')).toBe('export const a = 1\n')
  })
})