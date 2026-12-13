import { useCallback, useEffect, useState } from 'react'
import type { Comment } from '../core/model'
import { ShareError, listComments, type ListCommentsInput } from '../core/share/client'
import { useDialogFocus } from '../hooks/useDialogFocus'

export interface ShareCommentsDialogProps {
  baseUrl: string
  id: string
  title?: string
  client?: (input: ListCommentsInput) => Promise<Comment[]>
  onClose: () => void
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; comments: Comment[] }
  | { kind: 'error'; message: string }

function errorMessage(cause: unknown): string {
  if (cause instanceof ShareError) return cause.message
  return cause instanceof Error ? cause.message : String(cause)
}

function targetLabel(comment: Comment): string {
  return comment.target.kind === 'change'
    ? `Изменение · ${comment.target.path}`
    : 'Комментарий к шагу'
}

/**
 * Показывает отправителю комментарии к опубликованной сессии. Локальные
 * заметки автора здесь не читаются и не меняются.
 */
export function ShareCommentsDialog({
  baseUrl,
  id,
  title,
  client = listComments,
  onClose,
}: ShareCommentsDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setState({ kind: 'loading' })
    void (async () => {
      try {
        const comments = await client({ baseUrl, id })
        if (!active) return
        setState({ kind: 'ready', comments })
      } catch (cause) {
        if (!active) return
        setState({ kind: 'error', message: errorMessage(cause) })
      }
    })()
    return () => {
      active = false
    }
  }, [baseUrl, id, attempt, client])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  return (
    <div
      className="dialog-overlay comments-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="share-comments-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog comments-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-comments-title"
        data-testid="share-comments-dialog"
      >
        <div className="dialog-header comments-header">
          <h2 className="dialog-title" id="share-comments-title">
            Комментарии к ссылке
            {state.kind === 'ready' ? <span className="count">{state.comments.length}</span> : null}
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть комментарии"
            data-testid="share-comments-close"
          >
            Закрыть
          </button>
        </div>

        {title ? <p className="comments-hint">{title}</p> : null}

        {state.kind === 'loading' ? (
          <p className="comments-status" role="status" data-testid="share-comments-loading">
            Загружаем комментарии…
          </p>
        ) : null}

        {state.kind === 'error' ? (
          <>
            <p className="comments-error" role="alert" data-testid="share-comments-error">
              {state.message}
            </p>
            <div className="comments-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={retry}
                data-testid="share-comments-retry"
              >
                Повторить
              </button>
            </div>
          </>
        ) : null}

        {state.kind === 'ready' && state.comments.length === 0 ? (
          <p className="empty-hint" data-testid="share-comments-empty">
            Комментариев пока нет.
          </p>
        ) : null}

        {state.kind === 'ready' && state.comments.length > 0 ? (
          <ul className="comments-list" data-testid="share-comments-list">
            {state.comments.map((comment) => (
              <li key={comment.id} className="comments-entry-static" data-testid="share-comments-item">
                <span className="comments-entry-head">
                  <span className="comments-entry-title">{targetLabel(comment)}</span>
                </span>
                <span className="comments-entry-text">{comment.text}</span>
                {comment.author ? (
                  <span className="comments-entry-author">— {comment.author}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
