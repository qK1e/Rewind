import { useState } from 'react'
import { MAX_COMMENT_AUTHOR_LENGTH, MAX_COMMENT_TEXT_LENGTH } from '../core/comments/comments'
import { ShareError } from '../core/share/client'
import type { Comment, NoteTarget } from '../core/model'

export interface CommentThreadProps {
  comments: readonly Comment[]
  target: NoteTarget
  /** Просмотр по ссылке разрешает добавление; обычное приложение — нет. */
  canComment?: boolean
  limitReached?: boolean
  addLabel?: string
  testId?: string
  /** Необязательное имя комментатора, общее для редактора просмотра. */
  author?: string
  onAuthorChange?: (value: string) => void
  onAdd?: (target: NoteTarget, text: string) => Promise<unknown>
}

interface Draft {
  text: string
  sending: boolean
  error: string | null
}

function errorMessage(cause: unknown): string {
  if (cause instanceof ShareError) return cause.message
  return cause instanceof Error ? cause.message : String(cause)
}

function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

/**
 * Список комментариев цели и редактор нового комментария. Комментарии
 * append-only: уже отправленные записи не редактируются и не удаляются.
 */
export function CommentThread({
  comments,
  target,
  canComment = false,
  limitReached = false,
  addLabel = 'Комментарий',
  testId = 'comment-thread',
  author,
  onAuthorChange,
  onAdd,
}: CommentThreadProps) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const length = draft?.text.length ?? 0
  const canWrite = canComment && Boolean(onAdd)

  if (!canWrite && comments.length === 0) return null

  const submit = async () => {
    if (!draft || draft.sending) return
    const text = draft.text.trim()
    if (!text) return
    setDraft({ text: draft.text, sending: true, error: null })
    try {
      await onAdd?.(target, text)
      setDraft(null)
    } catch (cause) {
      setDraft({ text: draft.text, sending: false, error: errorMessage(cause) })
    }
  }

  return (
    <div className="comment-thread" data-testid={testId} onClick={stop} onPointerDown={stop}>
      {comments.length > 0 ? (
        <ul className="comment-list">
          {comments.map((comment) => (
            <li key={comment.id} className="comment-item" data-testid="comment-item">
              <p className="comment-text" data-testid="comment-text">
                {comment.text}
              </p>
              {comment.author ? (
                <span className="comment-author" data-testid="comment-author">
                  — {comment.author}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canWrite ? (
        draft ? (
          <div className="comment-editor">
            {onAuthorChange ? (
              <label className="comment-author-field">
                <span className="comment-author-label">Ваше имя (необязательно)</span>
                <input
                  type="text"
                  className="comment-author-input"
                  value={author ?? ''}
                  maxLength={MAX_COMMENT_AUTHOR_LENGTH}
                  placeholder="Анонимно"
                  onChange={(event) => onAuthorChange(event.target.value)}
                  data-testid="comment-author-input"
                />
              </label>
            ) : null}
            <textarea
              className="comment-input"
              value={draft.text}
              maxLength={MAX_COMMENT_TEXT_LENGTH}
              rows={3}
              aria-label="Текст комментария"
              placeholder="Оставьте комментарий к этому шагу или изменению"
              autoFocus
              onChange={(event) =>
                setDraft({ ...draft, text: event.target.value, error: null })
              }
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setDraft(null)
                }
              }}
              data-testid="comment-input"
            />
            <div className="comment-editor-row">
              <span
                className={`comment-length${length >= MAX_COMMENT_TEXT_LENGTH ? ' is-limit' : ''}`}
                data-testid="comment-length"
              >
                {length} / {MAX_COMMENT_TEXT_LENGTH}
              </span>
              <span className="comment-editor-actions">
                <button
                  type="button"
                  className="comment-save"
                  disabled={draft.sending}
                  onClick={(event) => {
                    event.stopPropagation()
                    void submit()
                  }}
                  data-testid="comment-save"
                >
                  {draft.sending ? 'Отправляем…' : 'Отправить'}
                </button>
                <button
                  type="button"
                  className="comment-cancel"
                  onClick={(event) => {
                    event.stopPropagation()
                    setDraft(null)
                  }}
                  data-testid="comment-cancel"
                >
                  Отмена
                </button>
              </span>
            </div>
            {length >= MAX_COMMENT_TEXT_LENGTH ? (
              <span className="comment-limit" role="status">
                Достигнут лимит длины комментария.
              </span>
            ) : null}
            {draft.error ? (
              <p className="comment-error" role="alert" data-testid="comment-error">
                {draft.error}
              </p>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            className="comment-add"
            disabled={limitReached}
            onClick={(event) => {
              event.stopPropagation()
              setDraft({ text: '', sending: false, error: null })
            }}
            aria-label={addLabel}
            data-testid="comment-add"
          >
            <span aria-hidden="true">💬</span> {comments.length > 0 ? 'Ещё комментарий' : addLabel}
          </button>
        )
      ) : null}

      {canWrite && limitReached && !draft ? (
        <span className="comment-limit" role="status" data-testid="comment-limit">
          Достигнут лимит комментариев для этой ссылки.
        </span>
      ) : null}
    </div>
  )
}
