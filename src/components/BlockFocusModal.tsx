import { useEffect, useRef } from 'react'
import type { Comment, Note, NoteTarget, SessionEvent } from '../core/model'
import { stepComments } from '../core/comments/comments'
import { stepNotes } from '../core/notes/notes'
import { BlockContent } from './BlockContent'
import { CommentThread } from './CommentThread'
import { NoteThread } from './NoteThread'

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], .cm-editor'

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null
}

export interface BlockFocusPosition {
  current: number
  total: number
}

export interface BlockFocusModalProps {
  event: SessionEvent
  conflict: boolean
  notes?: readonly Note[]
  noteReadOnly?: boolean
  noteLimitReached?: boolean
  onSaveNote?: (eventId: string, noteId: string | null, text: string) => void
  onDeleteNote?: (noteId: string) => void
  comments?: readonly Comment[]
  canComment?: boolean
  commentLimitReached?: boolean
  commentAuthor?: string
  onCommentAuthorChange?: (value: string) => void
  onAddComment?: (target: NoteTarget, text: string) => Promise<unknown>
  onClose: () => void
  /** Позиция открытого блока в списке блоков. */
  position?: BlockFocusPosition | null
  canPrev?: boolean
  canNext?: boolean
  onPrev?: () => void
  onNext?: () => void
  /** Управление воспроизведением текущего блока (клавиша `space`). */
  onTogglePlay?: () => void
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
  comments,
  canComment = false,
  commentLimitReached = false,
  commentAuthor,
  onCommentAuthorChange,
  onAddComment,
  onClose,
  position,
  canPrev = false,
  canNext = false,
  onPrev,
  onNext,
  onTogglePlay,
}: BlockFocusModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const onPrevRef = useRef(onPrev)
  const onNextRef = useRef(onNext)
  const onTogglePlayRef = useRef(onTogglePlay)

  useEffect(() => {
    onCloseRef.current = onClose
    onPrevRef.current = onPrev
    onNextRef.current = onNext
    onTogglePlayRef.current = onTogglePlay
  })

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

      if (
        keyEvent.key === 'ArrowLeft' ||
        keyEvent.key === 'ArrowRight' ||
        keyEvent.code === 'Space'
      ) {
        if (keyEvent.ctrlKey || keyEvent.altKey || keyEvent.metaKey) return
        if (isEditableTarget(keyEvent.target)) return
        if (keyEvent.key === 'ArrowLeft' && onPrevRef.current) {
          keyEvent.preventDefault()
          onPrevRef.current()
          return
        }
        if (keyEvent.key === 'ArrowRight' && onNextRef.current) {
          keyEvent.preventDefault()
          onNextRef.current()
          return
        }
        if (keyEvent.code === 'Space' && onTogglePlayRef.current) {
          keyEvent.preventDefault()
          onTogglePlayRef.current()
          return
        }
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

  const rowComments = comments ? stepComments(comments, event.id) : []
  const commentThread =
    comments && (rowComments.length > 0 || (canComment && onAddComment)) ? (
      <CommentThread
        comments={rowComments}
        target={{ kind: 'step', eventId: event.id }}
        canComment={canComment}
        limitReached={commentLimitReached}
        author={commentAuthor}
        onAuthorChange={onCommentAuthorChange}
        testId="focus-comment-thread"
        onAdd={onAddComment}
      />
    ) : null

  const showNav = Boolean(onPrev || onNext)
  const positionLabel = position ? `${position.current}/${position.total}` : '–/–'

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
          {showNav ? (
            <div className="block-focus-nav" role="group" aria-label="Навигация по блокам">
              <button
                type="button"
                className="block-focus-nav-button"
                onClick={onPrev}
                disabled={!canPrev}
                title="Предыдущий блок (←)"
                aria-keyshortcuts="ArrowLeft"
                data-testid="block-focus-prev"
              >
                ‹
              </button>
              <span
                className="block-focus-position"
                aria-label={`Блок ${positionLabel}`}
                data-testid="block-focus-position"
              >
                {positionLabel}
              </span>
              <button
                type="button"
                className="block-focus-nav-button"
                onClick={onNext}
                disabled={!canNext}
                title="Следующий блок (→)"
                aria-keyshortcuts="ArrowRight"
                data-testid="block-focus-next"
              >
                ›
              </button>
            </div>
          ) : null}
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
              commentCount={rowComments.length}
            />
          </div>
          {noteThread ? <div className="block-focus-notes">{noteThread}</div> : null}
          {commentThread ? (
            <div className="block-focus-comments">{commentThread}</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
