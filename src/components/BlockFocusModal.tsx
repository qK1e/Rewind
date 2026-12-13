import { useEffect, useRef } from 'react'
import type { Note, SessionEvent } from '../core/model'
import { stepNotes } from '../core/notes/notes'
import { BlockContent } from './BlockContent'
import { NoteThread } from './NoteThread'

export interface BlockFocusModalProps {
  event: SessionEvent
  conflict: boolean
  notes?: readonly Note[]
  noteReadOnly?: boolean
  noteLimitReached?: boolean
  onSaveNote?: (eventId: string, noteId: string | null, text: string) => void
  onDeleteNote?: (noteId: string) => void
  onClose: () => void
  /** Рабочее пространство сессии для сокращения путей в tool-карточках. */
  workspace?: string
  /** Сокращать ли пути в заголовке tool-карточки. */
  shortenPaths?: boolean
}

function blockClassName(event: SessionEvent): string {
  const kind =
    event.kind === 'user_message'
      ? 'bubble user'
      : event.kind === 'assistant_message'
        ? 'bubble assistant'
        : event.kind === 'reasoning'
          ? 'reasoning'
          : 'tool-card'
  return `${kind}${event.agent?.path ? ' is-subagent' : ''}`
}

export function BlockFocusModal({
  event,
  conflict,
  notes,
  noteReadOnly = false,
  noteLimitReached = false,
  onSaveNote,
  onDeleteNote,
  onClose,
  workspace,
  shortenPaths,
}: BlockFocusModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()

    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        keyEvent.preventDefault()
        onCloseRef.current()
        return
      }
      if (keyEvent.key !== 'Tab') return

      const dialog = dialogRef.current
      if (!dialog) return
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const inside = active instanceof HTMLElement && dialog.contains(active)
      const atEdge = !inside || active === dialog

      if (keyEvent.shiftKey) {
        if (atEdge || active === first) {
          keyEvent.preventDefault()
          last.focus()
        }
        return
      }

      if (atEdge || active === last) {
        keyEvent.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      const previous = previousFocusRef.current
      if (previous && previous.isConnected) previous.focus()
    }
  }, [])

  const rowNotes = notes ? stepNotes(notes, event.id) : []
  const noteThread =
    notes && (rowNotes.length > 0 || (!noteReadOnly && onSaveNote)) ? (
      <NoteThread
        notes={rowNotes}
        readOnly={noteReadOnly}
        limitReached={noteLimitReached}
        testId="focus-note-thread"
        onSave={(noteId, text) => onSaveNote?.(event.id, noteId, text)}
        onDelete={onDeleteNote}
      />
    ) : null

  return (
    <div
      className="block-focus-overlay"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) onClose()
      }}
      data-testid="block-focus-overlay"
    >
      <div
        ref={dialogRef}
        className="block-focus-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-focus-title"
        tabIndex={-1}
        data-testid="block-focus-dialog"
      >
        <div className="block-focus-header">
          <h2 id="block-focus-title" className="block-focus-title">
            Блок диалога
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="block-focus-close"
            onClick={onClose}
            aria-label="Закрыть"
            data-testid="block-focus-close"
          >
            Закрыть
          </button>
        </div>
        <div className="block-focus-content">
          <div className={`focus-block ${blockClassName(event)}`}>
            <BlockContent
              event={event}
              conflict={conflict}
              fraction={1}
              noteCount={rowNotes.length}
              workspace={workspace}
              shortenPaths={shortenPaths}
            />
          </div>
          {noteThread ? <div className="block-focus-notes">{noteThread}</div> : null}
        </div>
      </div>
    </div>
  )
}
