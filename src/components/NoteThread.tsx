import { useState } from 'react'
import type { Note } from '../core/model'
import { MAX_NOTE_TEXT_LENGTH } from '../core/notes/notes'

export interface NoteThreadProps {
  notes: readonly Note[]
  readOnly?: boolean
  editable?: boolean
  initialEditing?: boolean
  limitReached?: boolean
  addLabel?: string
  testId?: string
  onSave?: (noteId: string | null, text: string) => void
  onDelete?: (noteId: string) => void
}

interface Draft {
  id: string | null
  text: string
}

function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

/**
 * Список заметок и редактор одной заметки. В режиме просмотра по ссылке
 * остаётся только текст: без кнопок изменения и удаления.
 */
export function NoteThread({
  notes,
  readOnly = false,
  editable = true,
  initialEditing = false,
  limitReached = false,
  addLabel = 'Заметка',
  testId = 'note-thread',
  onSave,
  onDelete,
}: NoteThreadProps) {
  const [draft, setDraft] = useState<Draft | null>(() =>
    initialEditing ? { id: null, text: '' } : null,
  )
  const length = draft?.text.length ?? 0
  const canEdit = editable && !readOnly

  if (readOnly && notes.length === 0) return null

  const save = () => {
    if (!draft) return
    const text = draft.text.trim()
    if (!text) {
      if (draft.id && onDelete) onDelete(draft.id)
      setDraft(null)
      return
    }
    onSave?.(draft.id, text)
    setDraft(null)
  }

  return (
    <div
      className="note-thread"
      data-testid={testId}
      onClick={stop}
      onPointerDown={stop}
    >
      {notes.length > 0 ? (
        <ul className="note-list">
          {notes.map((note) => (
            <li key={note.id} className="note-item" data-testid="note-item">
              <p className="note-text">{note.text}</p>
              {canEdit ? (
                <span className="note-actions">
                  <button
                    type="button"
                    className="note-action"
                    onClick={(event) => {
                      event.stopPropagation()
                      setDraft({ id: note.id, text: note.text })
                    }}
                    aria-label="Изменить заметку"
                    data-testid="note-edit"
                  >
                    изменить
                  </button>
                  <button
                    type="button"
                    className="note-action"
                    onClick={(event) => {
                      event.stopPropagation()
                      onDelete?.(note.id)
                      if (draft?.id === note.id) setDraft(null)
                    }}
                    aria-label="Удалить заметку"
                    data-testid="note-delete"
                  >
                    удалить
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canEdit ? (
        draft ? (
        <div className="note-editor">
          <textarea
            className="note-input"
            value={draft.text}
            maxLength={MAX_NOTE_TEXT_LENGTH}
            rows={3}
            aria-label="Текст заметки"
            placeholder="Что важно отметить в этом шаге или изменении?"
            autoFocus
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setDraft(null)
              }
            }}
            data-testid="note-input"
          />
          <div className="note-editor-row">
            <span
              className={`note-length${length >= MAX_NOTE_TEXT_LENGTH ? ' is-limit' : ''}`}
              data-testid="note-length"
            >
              {length} / {MAX_NOTE_TEXT_LENGTH}
            </span>
            <span className="note-editor-actions">
              <button
                type="button"
                className="note-save"
                onClick={(event) => {
                  event.stopPropagation()
                  save()
                }}
                data-testid="note-save"
              >
                Сохранить
              </button>
              <button
                type="button"
                className="note-cancel"
                onClick={(event) => {
                  event.stopPropagation()
                  setDraft(null)
                }}
                data-testid="note-cancel"
              >
                Отмена
              </button>
            </span>
          </div>
          {length >= MAX_NOTE_TEXT_LENGTH ? (
            <span className="note-limit" role="status">
              Достигнут лимит длины заметки.
            </span>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          className="note-add"
          disabled={limitReached}
          onClick={(event) => {
            event.stopPropagation()
            setDraft({ id: null, text: '' })
          }}
          aria-label={addLabel}
          data-testid="note-add"
        >
          <span aria-hidden="true">✎</span> {notes.length > 0 ? 'Ещё заметка' : addLabel}
        </button>
        )
      ) : null}

      {!readOnly && limitReached && !draft ? (
        <span className="note-limit" role="status" data-testid="note-limit">
          Достигнут лимит заметок на сессию.
        </span>
      ) : null}
    </div>
  )
}