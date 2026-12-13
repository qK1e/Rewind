import { useMemo } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import type { Comment, SessionEvent } from '../core/model'
import { useDialogFocus } from '../hooks/useDialogFocus'

export interface CommentsDialogProps {
  comments: readonly Comment[]
  steps: readonly ReplayStep[]
  onNavigate: (comment: Comment) => void
  onClose: () => void
}

function eventLabel(event: SessionEvent | undefined): string {
  if (!event) return 'шаг'
  if (event.kind === 'user_message') return 'сообщение пользователя'
  if (event.kind === 'assistant_message') return 'сообщение агента'
  if (event.kind === 'reasoning') return 'размышление'
  return 'вызов инструмента'
}

interface CommentEntry {
  comment: Comment
  stepIndex: number
  title: string
  meta: string
}

function buildEntries(
  comments: readonly Comment[],
  steps: readonly ReplayStep[],
): CommentEntry[] {
  const indexById = new Map(steps.map((step, index) => [step.event.id, index]))
  const entries: CommentEntry[] = []
  for (const comment of comments) {
    const index = indexById.get(comment.target.eventId)
    if (index === undefined) continue
    const step = steps[index]
    const title =
      comment.target.kind === 'change' ? comment.target.path : eventLabel(step?.event)
    const meta =
      comment.target.kind === 'change'
        ? `Комментарий к изменению · шаг ${index + 1}`
        : `Комментарий к шагу ${index + 1}`
    entries.push({ comment, stepIndex: index, title, meta })
  }
  return entries.sort((left, right) => {
    if (left.stepIndex !== right.stepIndex) return left.stepIndex - right.stepIndex
    return left.comment.createdAt - right.comment.createdAt
  })
}

export function CommentsDialog({
  comments,
  steps,
  onNavigate,
  onClose,
}: CommentsDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)
  const entries = useMemo(() => buildEntries(comments, steps), [comments, steps])

  return (
    <div
      className="dialog-overlay comments-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="comments-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog comments-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="comments-dialog-title"
        data-testid="comments-dialog"
      >
        <div className="dialog-header comments-header">
          <h2 className="dialog-title" id="comments-dialog-title">
            Комментарии
            <span className="count">{entries.length}</span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть список комментариев"
            data-testid="comments-close"
          >
            Закрыть
          </button>
        </div>

        <p className="comments-hint">
          Комментарии получателей этой ссылки. Это отдельные записи, не заметки автора.
        </p>

        {entries.length === 0 ? (
          <p className="empty-hint" data-testid="comments-empty">
            Пока нет комментариев. Оставьте комментарий у шага или в заголовке изменения файла.
          </p>
        ) : (
          <ul className="comments-list">
            {entries.map((entry) => (
              <li key={entry.comment.id}>
                <button
                  type="button"
                  className="comments-entry"
                  onClick={() => onNavigate(entry.comment)}
                  data-testid="comments-entry"
                >
                  <span className="comments-entry-head">
                    <span className="comments-entry-title">{entry.title}</span>
                    <span className="comments-entry-meta">{entry.meta}</span>
                  </span>
                  <span className="comments-entry-text">{entry.comment.text}</span>
                  {entry.comment.author ? (
                    <span className="comments-entry-author">— {entry.comment.author}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
