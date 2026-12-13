import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import type { Comment, Note } from '../core/model'
import { isContentKnown } from '../lib/codePanel'
import type { DiffStats } from '../lib/diff'
import { CommentThread } from './CommentThread'
import { DiffView } from './DiffView'
import type { FileViewMode } from './FileHistoryControls'
import { NoteThread } from './NoteThread'

const CodeEditor = lazy(() =>
  import('./CodeEditor').then((module) => ({ default: module.CodeEditor })),
)

const NO_CHANGED_LINES: number[] = []

interface CodeViewerProps {
  files: Map<string, string>
  path: string | null
  typing: boolean
  conflict: boolean
  diff: DiffStats | null
  changedLines: readonly number[]
  mode: FileViewMode
  before: string | null
  diffText: string | null
  contentUnavailable?: boolean
  searchQuery?: string
  searchPhrase?: boolean
  history?: ReactNode
  fileNoteCount?: number
  changeNotes?: readonly Note[]
  showChangeNotes?: boolean
  changeEditable?: boolean
  noteReadOnly?: boolean
  noteLimitReached?: boolean
  onSaveChangeNote?: (noteId: string | null, text: string) => void
  onDeleteNote?: (noteId: string) => void
  fileCommentCount?: number
  changeComments?: readonly Comment[]
  canComment?: boolean
  commentLimitReached?: boolean
  commentAuthor?: string
  onCommentAuthorChange?: (value: string) => void
  onAddChangeComment?: (text: string) => Promise<unknown>
}

export function CodeViewer({
  files,
  path,
  typing,
  conflict,
  diff,
  changedLines,
  mode,
  before,
  diffText,
  contentUnavailable = false,
  searchQuery = '',
  searchPhrase = false,
  history,
  fileNoteCount = 0,
  changeNotes,
  showChangeNotes = false,
  changeEditable = false,
  noteReadOnly = false,
  noteLimitReached = false,
  onSaveChangeNote,
  onDeleteNote,
  fileCommentCount = 0,
  changeComments,
  canComment = false,
  commentLimitReached = false,
  commentAuthor,
  onCommentAuthorChange,
  onAddChangeComment,
}: CodeViewerProps) {
  const [changeEditorOpen, setChangeEditorOpen] = useState(false)
  const changeView = before !== null
  const activeMode: FileViewMode = changeView ? mode : 'after'
  const content =
    activeMode === 'before' && before !== null ? before : path ? (files.get(path) ?? '') : ''
  // Подсчёт строк дорог для больших файлов, а время воспроизведения меняется
  // на каждом кадре: пересчитываем только при изменении самого содержимого.
  const lineCount = useMemo(
    () => (content.length === 0 ? 0 : content.split('\n').length),
    [content],
  )
  const showDiff = changeView && activeMode === 'diff'
  const showTyping = typing && activeMode === 'after'
  const showChangedLines = activeMode === 'after' ? changedLines : NO_CHANGED_LINES
  const diffEmpty = showDiff && diffText === ''
  const contentKnown = isContentKnown(path, files, before)
  const showUnavailable = path !== null && !showDiff && !contentKnown

  return (
    <section className="code-viewer">
      <div className="code-header">
        <span className="code-path" data-testid="code-path">
          {path ?? 'Файл не выбран'}
        </span>
        {showTyping ? <span className="badge typing">печатает…</span> : null}
        {conflict ? <span className="badge warn">конфликт патча</span> : null}
        {contentUnavailable ? <span className="badge warn">только diff</span> : null}
        {showDiff && diffText ? <span className="badge diff">unified diff</span> : null}
        {diff && diff.added > 0 ? <span className="badge add">+{diff.added}</span> : null}
        {diff && diff.removed > 0 ? <span className="badge del">−{diff.removed}</span> : null}
        {fileNoteCount > 0 ? (
          <span
            className="note-badge"
            role="note"
            tabIndex={0}
            aria-label={`Заметок к файлу: ${fileNoteCount}`}
            title={`Заметок к файлу: ${fileNoteCount}`}
            data-testid="file-note-badge"
          >
            <span aria-hidden="true">✦</span> {fileNoteCount}
          </span>
        ) : null}
        {fileCommentCount > 0 ? (
          <span
            className="comment-badge"
            role="note"
            tabIndex={0}
            aria-label={`Комментариев к файлу: ${fileCommentCount}`}
            title={`Комментариев к файлу: ${fileCommentCount}`}
            data-testid="file-comment-badge"
          >
            <span aria-hidden="true">💬</span> {fileCommentCount}
          </span>
        ) : null}
        {path && showChangeNotes && changeEditable && !changeEditorOpen && (changeNotes?.length ?? 0) === 0 ? (
          <button
            type="button"
            className="note-add note-add-header"
            onClick={() => setChangeEditorOpen(true)}
            aria-label="Добавить заметку к изменению"
            data-testid="change-note-add"
          >
            <span aria-hidden="true">✎</span> Заметка
          </button>
        ) : null}
        {history}
        {path && !showDiff && contentKnown ? (
          <span className="code-meta">{lineCount} строк</span>
        ) : null}
      </div>

      {path && showChangeNotes && ((changeNotes?.length ?? 0) > 0 || changeEditorOpen) ? (
        <div className="code-notes">
          <NoteThread
            notes={changeNotes ?? []}
            readOnly={noteReadOnly}
            editable={changeEditable}
            initialEditing={changeEditorOpen && (changeNotes?.length ?? 0) === 0}
            limitReached={noteLimitReached}
            addLabel="Заметка к изменению"
            testId="change-note-thread"
            onSave={(noteId, text) => {
              onSaveChangeNote?.(noteId, text)
              setChangeEditorOpen(false)
            }}
            onDelete={onDeleteNote}
          />
        </div>
      ) : null}

      {path && showChangeNotes && ((changeComments?.length ?? 0) > 0 || canComment) ? (
        <div className="code-comments">
          <CommentThread
            comments={changeComments ?? []}
            target={{ kind: 'change', eventId: '', path }}
            canComment={canComment}
            limitReached={commentLimitReached}
            addLabel="Комментарий к изменению"
            author={commentAuthor}
            onAuthorChange={onCommentAuthorChange}
            testId="change-comment-thread"
            onAdd={
              onAddChangeComment
                ? (_target, text) => onAddChangeComment(text)
                : undefined
            }
          />
        </div>
      ) : null}

      {path ? (
        showUnavailable ? (
          <div className="code-empty" data-testid="content-unavailable">
            <p>Содержимое недоступно для этого файла.</p>
          </div>
        ) : (
          <div className="code-scroll">
            {showDiff ? (
              diffText ? (
                <DiffView patch={diffText} />
              ) : (
                <div className="code-empty">
                  <p>
                    {diffEmpty
                      ? 'В этом шаге нет текстовых изменений.'
                      : 'Diff недоступен для этого шага.'}
                  </p>
                </div>
              )
            ) : (
              <Suspense
                fallback={
                  <div className="code-empty">
                    <p>Загрузка редактора…</p>
                  </div>
                }
              >
                <CodeEditor
                  content={content}
                  path={path}
                  typing={showTyping}
                  changedLines={showChangedLines}
                  searchQuery={searchQuery}
                  searchPhrase={searchPhrase}
                />
              </Suspense>
            )}
          </div>
        )
      ) : (
        <div className="code-empty">
          <p>Выберите файл слева или запустите воспроизведение.</p>
        </div>
      )}
    </section>
  )
}
