import { useMemo } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import type { Note, SessionEvent } from '../core/model'
import { useDialogFocus } from '../hooks/useDialogFocus'

export interface NotesDialogProps {
  notes: readonly Note[]
  steps: readonly ReplayStep[]
  readOnly?: boolean
  onNavigate: (note: Note) => void
  onClose: () => void
}

function eventLabel(event: SessionEvent | undefined): string {
  if (!event) return 'шаг'
  if (event.kind === 'user_message') return 'сообщение пользователя'
  if (event.kind === 'assistant_message') return 'сообщение агента'
  if (event.kind === 'reasoning') return 'размышление'
  return 'вызов инструмента'
}

interface NoteEntry {
  note: Note
  stepIndex: number
  title: string
  meta: string
}

function buildEntries(notes: readonly Note[], steps: readonly ReplayStep[]): NoteEntry[] {
  const indexById = new Map(steps.map((step, index) => [step.event.id, index]))
  const entries: NoteEntry[] = []
  for (const note of notes) {
    const index = indexById.get(note.target.eventId)
    if (index === undefined) continue
    const step = steps[index]
    const title =
      note.target.kind === 'change' ? note.target.path : eventLabel(step?.event)
    const meta =
      note.target.kind === 'change'
        ? `Изменение файла · шаг ${index + 1}`
        : `Шаг ${index + 1}`
    entries.push({ note, stepIndex: index, title, meta })
  }
  return entries.sort((left, right) => {
    if (left.stepIndex !== right.stepIndex) return left.stepIndex - right.stepIndex
    return left.note.createdAt - right.note.createdAt
  })
}

export function NotesDialog({
  notes,
  steps,
  readOnly = false,
  onNavigate,
  onClose,
}: NotesDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)
  const entries = useMemo(() => buildEntries(notes, steps), [notes, steps])

  return (
    <div
      className="dialog-overlay notes-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="notes-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog notes-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-dialog-title"
        data-testid="notes-dialog"
      >
        <div className="dialog-header notes-header">
          <h2 className="dialog-title" id="notes-dialog-title">
            Заметки
            <span className="count">{entries.length}</span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть список заметок"
            data-testid="notes-close"
          >
            Закрыть
          </button>
        </div>

        {readOnly ? (
          <p className="notes-hint">Просмотр по ссылке: заметки доступны только для чтения.</p>
        ) : null}

        {entries.length === 0 ? (
          <p className="empty-hint" data-testid="notes-empty">
            Пока нет заметок. Добавьте заметку у шага или в заголовке изменения файла.
          </p>
        ) : (
          <ul className="notes-list">
            {entries.map((entry) => (
              <li key={entry.note.id}>
                <button
                  type="button"
                  className="notes-entry"
                  onClick={() => onNavigate(entry.note)}
                  data-testid="notes-entry"
                >
                  <span className="notes-entry-head">
                    <span className="notes-entry-title">{entry.title}</span>
                    <span className="notes-entry-meta">{entry.meta}</span>
                  </span>
                  <span className="notes-entry-text">{entry.note.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}