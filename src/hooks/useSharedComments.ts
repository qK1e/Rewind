import { useCallback, useEffect, useState } from 'react'
import { coerceComments } from '../core/comments/comments'
import type { Comment, NoteTarget } from '../core/model'
import { isAbortError } from '../core/pipeline/client'
import {
  ShareError,
  addComment as addCommentRequest,
  listComments as listCommentsRequest,
  type AddCommentInput,
  type ListCommentsInput,
} from '../core/share/client'
import { shareViewerBaseUrl } from '../lib/shareRoute'

export type SharedCommentsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; comments: Comment[] }
  | { kind: 'error'; message: string }

export interface UseSharedCommentsOptions {
  list?: (input: ListCommentsInput) => Promise<Comment[]>
  add?: (input: AddCommentInput) => Promise<Comment>
  origin?: string
}

function errorMessage(cause: unknown): string {
  if (cause instanceof ShareError) return cause.message
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Загружает комментарии опубликованной сессии и отправляет новые.
 * Ошибка загрузки не влияет на показ самой сессии: хук отдаёт её отдельным
 * состоянием, а вызывающий код решает, как её показать.
 */
export function useSharedComments(
  shareId: string | null,
  options: UseSharedCommentsOptions = {},
) {
  const list = options.list ?? listCommentsRequest
  const add = options.add ?? addCommentRequest
  const origin = options.origin ?? shareViewerBaseUrl()

  const [state, setState] = useState<SharedCommentsState>(() =>
    shareId ? { kind: 'loading' } : { kind: 'idle' },
  )
  const [attempt, setAttempt] = useState(0)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!shareId) {
      setState({ kind: 'idle' })
      return
    }
    const controller = new AbortController()
    setState({ kind: 'loading' })

    void (async () => {
      try {
        const comments = await list({ baseUrl: origin, id: shareId, signal: controller.signal })
        if (controller.signal.aborted) return
        setState({ kind: 'ready', comments: coerceComments(comments) })
      } catch (cause) {
        if (controller.signal.aborted || isAbortError(cause)) return
        setState({ kind: 'error', message: errorMessage(cause) })
      }
    })()

    return () => controller.abort()
  }, [shareId, attempt, origin, list])

  const retry = useCallback(() => {
    setAttempt((value) => value + 1)
  }, [])

  const addComment = useCallback(
    async (target: NoteTarget, text: string, author?: string): Promise<Comment> => {
      if (!shareId) throw new ShareError('invalid_payload', undefined, 'Ссылка не открыта')
      setSending(true)
      try {
        const created = await add({ baseUrl: origin, id: shareId, target, text, author })
        setState((previous) => {
          const current = previous.kind === 'ready' ? previous.comments : []
          return { kind: 'ready', comments: coerceComments([...current, created]) }
        })
        return created
      } finally {
        setSending(false)
      }
    },
    [shareId, origin, add],
  )

  return { state, retry, addComment, sending }
}
