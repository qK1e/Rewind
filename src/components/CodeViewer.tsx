import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { isContentKnown } from '../lib/codePanel'
import type { DiffStats } from '../lib/diff'
import { DiffView } from './DiffView'
import type { FileViewMode } from './FileHistoryControls'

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
}: CodeViewerProps) {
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
        {history}
        {path && !showDiff && contentKnown ? (
          <span className="code-meta">{lineCount} строк</span>
        ) : null}
      </div>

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
