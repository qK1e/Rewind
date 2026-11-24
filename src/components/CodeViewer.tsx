import { lazy, Suspense } from 'react'
import type { DiffStats } from '../lib/diff'
import { DiffView } from './DiffView'

const CodeEditor = lazy(() =>
  import('./CodeEditor').then((module) => ({ default: module.CodeEditor })),
)

interface CodeViewerProps {
  files: Map<string, string>
  path: string | null
  typing: boolean
  conflict: boolean
  patch: string | null
  diff: DiffStats | null
  changedLines: readonly number[]
}

export function CodeViewer({
  files,
  path,
  typing,
  conflict,
  patch,
  diff,
  changedLines,
}: CodeViewerProps) {
  const content = path ? (files.get(path) ?? '') : ''
  const lineCount = content.length === 0 ? 0 : content.split('\n').length
  const showPatch = conflict && patch !== null

  return (
    <section className="code-viewer">
      <div className="code-header">
        <span className="code-path" data-testid="code-path">
          {path ?? 'Файл не выбран'}
        </span>
        {typing ? <span className="badge typing">печатает…</span> : null}
        {conflict ? <span className="badge warn">конфликт патча</span> : null}
        {showPatch ? <span className="badge diff">unified diff</span> : null}
        {diff && diff.added > 0 ? <span className="badge add">+{diff.added}</span> : null}
        {diff && diff.removed > 0 ? <span className="badge del">−{diff.removed}</span> : null}
        {path && !showPatch ? <span className="code-meta">{lineCount} строк</span> : null}
      </div>

      {path ? (
        <div className="code-scroll">
          {showPatch ? (
            <DiffView patch={patch} />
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
                typing={typing}
                changedLines={changedLines}
              />
            </Suspense>
          )}
        </div>
      ) : (
        <div className="code-empty">
          <p>Выберите файл слева или запустите воспроизведение.</p>
        </div>
      )}
    </section>
  )
}
