import { describe, expect, it } from 'vitest'
import { parseSessionText } from '../adapters/generic'
import {
  sanitizeSession,
  serializeSession,
} from '../export/sessionExport'
import type { Note, Session } from '../model'
import { buildSharePayload } from '../share/payload'

const ROOT = 'C:\\Users\\anna\\work\\shop'
const PROJECT_FILE = `${ROOT}\\src\\cart.ts`

function sessionWithNotes(): Session {
  return {
    version: 1,
    id: 'demo',
    source: 'generic',
    title: 'Notes demo',
    directory: ROOT,
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_000, text: 'Проверь корзину' },
      {
        kind: 'tool',
        id: 'e2',
        ts: 2_000,
        callId: 'c1',
        status: 'completed',
        tool: { name: 'write_file', path: PROJECT_FILE, content: 'export const total = 0\n' },
      },
    ],
    notes: [
      {
        id: 'n1',
        target: { kind: 'step', eventId: 'e1' },
        text: `Смотри ${PROJECT_FILE} и /home/anna/.config/app/settings.json`,
        createdAt: 10,
        updatedAt: 20,
      },
      {
        id: 'n2',
        target: { kind: 'change', eventId: 'e2', path: PROJECT_FILE },
        text: 'Здесь неверная сумма',
        createdAt: 30,
        updatedAt: 40,
      },
    ],
  }
}

describe('экспорт заметок', () => {
  it('включает notes и санитизирует текст и путь цели', () => {
    const text = serializeSession(sessionWithNotes())
    const payload = JSON.parse(text) as Session

    expect(payload.notes).toHaveLength(2)
    expect(payload.notes?.[1]?.target).toEqual({
      kind: 'change',
      eventId: 'e2',
      path: 'src/cart.ts',
    })
    expect(payload.notes?.[0]?.text).toContain('src/cart.ts')
    expect(payload.notes?.[0]?.text).toContain('settings.json')
    expect(text).not.toContain('C:\\Users')
    expect(text).not.toContain('/home/anna')
  })

  it('не добавляет поле notes сессии без заметок', () => {
    const session = sessionWithNotes()
    delete session.notes
    const text = serializeSession(session)
    expect(text).not.toContain('"notes"')
    expect(JSON.parse(text) as Session).not.toHaveProperty('notes')
  })

  it('не мутирует заметки исходной сессии', () => {
    const session = sessionWithNotes()
    sanitizeSession(session)
    expect(session.notes?.[1]?.target).toEqual({
      kind: 'change',
      eventId: 'e2',
      path: PROJECT_FILE,
    })
  })

  it('переживает повторное открытие и не влияет на воспроизведение', () => {
    const imported = parseSessionText(serializeSession(sessionWithNotes()))

    expect(imported.notes?.map((note) => note.id)).toEqual(['n1', 'n2'])
    expect(imported.notes?.[1]?.target).toMatchObject({ kind: 'change', path: 'src/cart.ts' })
    expect(imported.events).toHaveLength(2)
  })
})

describe('payload публикации', () => {
  it('содержит санитизированные заметки', () => {
    const payload = buildSharePayload(sessionWithNotes())
    const notes = payload.notes as Note[]

    expect(notes).toHaveLength(2)
    expect(notes[1].target).toMatchObject({ kind: 'change', path: 'src/cart.ts' })
    expect(JSON.stringify(payload)).not.toContain('C:\\Users')
  })
})