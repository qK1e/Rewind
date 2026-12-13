import { memo, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { Comment, Note, NoteTarget, SessionEvent } from '../core/model'
import { stepComments } from '../core/comments/comments'
import { stepNotes } from '../core/notes/notes'
import { BlockContent } from './BlockContent'
import { CommentThread } from './CommentThread'
import { NoteThread } from './NoteThread'

export interface ChatRowProps {
  index: number
  /** Позиция строки в видимом списке для измерений виртуализации. */
  measureIndex?: number
  event: SessionEvent
  conflict: boolean
  isActive: boolean
  fraction: number
  highlightQuery?: string
  highlightPhrase?: boolean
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
  onSelect: (index: number) => void
  onExpand?: (event: SessionEvent, conflict: boolean) => void
  onMeasure?: (id: string, index: number, height: number, element: HTMLElement) => void
  outputRef?: RefObject<HTMLPreElement | null>
  onOutputScroll?: () => void
}

export const ChatRow = memo(function ChatRow({
  index,
  measureIndex,
  event,
  conflict,
  isActive,
  fraction,
  highlightQuery,
  highlightPhrase = false,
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
  onSelect,
  onExpand,
  onMeasure,
  outputRef,
  onOutputScroll,
}: ChatRowProps) {
  const rowRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!onMeasure) return
    const row = rowRef.current
    if (!row) return
    const report = () => {
      onMeasure(
        event.id,
        measureIndex ?? index,
        row.getBoundingClientRect().height,
        row,
      )
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(report)
    observer.observe(row)
    return () => observer.disconnect()
  }, [event.id, index, measureIndex, onMeasure])

  const agent = event.agent?.path ?? null
  const clickableClass = isActive ? '' : ' is-clickable'
  const activeClass = isActive ? ' is-active' : ''
  const subagentClass = agent ? ' is-subagent' : ''
  const baseClass = `${activeClass}${clickableClass}${subagentClass}`
  const selectStep = isActive ? undefined : () => onSelect(index)
  const selectTitle = isActive ? undefined : 'Перейти к шагу'
  const expand = onExpand ? () => onExpand(event, conflict) : undefined
  const rowNotes = notes ? stepNotes(notes, event.id) : []
  const noteThread =
    notes && (rowNotes.length > 0 || (!noteReadOnly && onSaveNote)) ? (
      <NoteThread
        notes={rowNotes}
        readOnly={noteReadOnly}
        limitReached={noteLimitReached}
        testId="step-note-thread"
        onSave={(noteId, text) => onSaveNote?.(event.id, noteId, text)}
        onDelete={onDeleteNote}
      />
    ) : null
  const noteCount = rowNotes.length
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
        testId="step-comment-thread"
        onAdd={onAddComment}
      />
    ) : null
  const commentCount = rowComments.length

  if (event.kind === 'user_message') {
    return (
      <div
        ref={rowRef}
        className={`bubble user${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          noteCount={noteCount}
          commentCount={commentCount}
          onExpand={expand}
        />
        {noteThread}
        {commentThread}
      </div>
    )
  }

  if (event.kind === 'assistant_message') {
    return (
      <div
        ref={rowRef}
        className={`bubble assistant${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          noteCount={noteCount}
          commentCount={commentCount}
          onExpand={expand}
        />
        {noteThread}
        {commentThread}
      </div>
    )
  }

  if (event.kind === 'reasoning') {
    return (
      <div
        ref={rowRef}
        className={`reasoning${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          noteCount={noteCount}
          commentCount={commentCount}
          onExpand={expand}
        />
        {noteThread}
        {commentThread}
      </div>
    )
  }

  return (
    <div
      ref={rowRef}
      className={`tool-card${baseClass}`}
      onClick={selectStep}
      title={selectTitle}
      data-step-index={index}
    >
      <BlockContent
        event={event}
        conflict={conflict}
        fraction={fraction}
        noteCount={noteCount}
        commentCount={commentCount}
        onExpand={expand}
        outputRef={isActive ? outputRef : undefined}
        onOutputScroll={isActive ? onOutputScroll : undefined}
      />
      {noteThread}
      {commentThread}
    </div>
  )
})
