import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  highlightSegments,
  SEARCH_RESULT_LIMIT,
  type DialogueField,
  type SearchHit,
  type SearchResults,
  type SearchScope,
} from '../core/search/sessionSearch'

const DIALOGUE_LABELS: Record<DialogueField, string> = {
  user: 'Вы',
  assistant: 'Агент',
  reasoning: 'Размышление',
  tool: 'Вывод инструмента',
}

const SCOPES: Array<{ id: SearchScope; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'dialogue', label: 'Диалог' },
  { id: 'files', label: 'Файлы' },
]

interface SearchDialogProps {
  open: boolean
  query: string
  exact: boolean
  building: boolean
  results: SearchResults
  focusMode: boolean
  onQueryChange: (value: string) => void
  onExactChange: (value: boolean) => void
  onNavigate: (hit: SearchHit) => void
  onClear: () => void
  onClose: () => void
}

function hitTitle(hit: SearchHit): string {
  if (hit.scope === 'dialogue') return DIALOGUE_LABELS[hit.field]
  return hit.path
}

function hitMeta(hit: SearchHit): string {
  if (hit.scope === 'dialogue') {
    return `Диалог · ${DIALOGUE_LABELS[hit.field]} · шаг ${hit.stepIndex + 1}`
  }
  const current = hit.current ? ' · текущее состояние' : ''
  return `Файлы · шаг ${hit.stepIndex + 1}${current}`
}

function scopeMatches(hit: SearchHit, scope: SearchScope): boolean {
  return scope === 'all' || hit.scope === scope
}

export function SearchDialog({
  open,
  query,
  exact,
  building,
  results,
  focusMode,
  onQueryChange,
  onExactChange,
  onNavigate,
  onClear,
  onClose,
}: SearchDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [scope, setScope] = useState<SearchScope>('all')

  const close = useCallback(() => {
    setScope('all')
    onClose()
  }, [onClose])

  const navigate = (hit: SearchHit) => {
    setScope('all')
    onNavigate(hit)
  }

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, close])

  const visibleHits = useMemo(
    () => results.hits.filter((hit) => scopeMatches(hit, scope)),
    [results.hits, scope],
  )
  const visibleMatches = useMemo(
    () => visibleHits.reduce((total, hit) => total + hit.count, 0),
    [visibleHits],
  )
  const hasQuery = query.trim().length > 0
  const matches = scope === 'all' ? results.totalMatches : visibleMatches
  const hitCount = scope === 'all' ? results.totalHits : visibleHits.length

  if (!open) return null

  return (
    <div
      className="dialog-overlay search-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      data-testid="search-overlay"
    >
      <div
        className="dialog search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Поиск по сессии"
        data-testid="search-dialog"
      >
        <div className="dialog-header search-header">
          <h2 className="dialog-title">Поиск</h2>
          <button
            type="button"
            className="dialog-close"
            onClick={close}
            aria-label="Закрыть поиск"
            data-testid="search-close"
          >
            Закрыть
          </button>
        </div>

        <div className="search-controls">
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Искать в диалоге и файлах"
            aria-label="Поисковый запрос"
            data-testid="search-input"
          />
          <label className="search-exact">
            <input
              type="checkbox"
              checked={exact}
              onChange={(event) => onExactChange(event.target.checked)}
              data-testid="search-exact"
            />
            Точная фраза
          </label>
          <button
            type="button"
            className="search-clear"
            onClick={onClear}
            disabled={!hasQuery}
            data-testid="search-clear"
          >
            Очистить
          </button>
        </div>

        <div className="search-scopes" role="group" aria-label="Область поиска">
          {SCOPES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`search-scope${scope === item.id ? ' is-active' : ''}`}
              aria-pressed={scope === item.id}
              onClick={() => setScope(item.id)}
              data-testid={`search-scope-${item.id}`}
            >
              {item.label}
            </button>
          ))}
          {focusMode ? (
            <span className="search-focus-hint" data-testid="search-focus-hint">
              только правки
            </span>
          ) : null}
        </div>

        <div className="search-summary" data-testid="search-summary">
          {building
            ? 'Строится индекс поиска…'
            : hasQuery
              ? `Совпадений: ${matches} · результатов: ${hitCount}`
              : 'Введите запрос, чтобы найти шаг или файл.'}
        </div>

        <div className="search-results" data-testid="search-results">
          {building ? (
            <p className="search-empty" data-testid="search-building">
              Индекс строится в фоне. Результаты появятся через мгновение.
            </p>
          ) : !hasQuery ? (
            <p className="search-empty">Поиск работает без учёта регистра.</p>
          ) : visibleHits.length === 0 ? (
            <p className="search-empty" data-testid="search-empty">
              Ничего не найдено.
            </p>
          ) : (
            <>
              {visibleHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  className="search-result"
                  onClick={() => navigate(hit)}
                  data-testid="search-result"
                  data-scope={hit.scope}
                  data-step-index={hit.stepIndex}
                  data-path={hit.scope === 'files' ? hit.path : undefined}
                >
                  <span className="search-result-head">
                    <span className="search-result-title">{hitTitle(hit)}</span>
                    <span className="search-result-count">
                      совпадений: {hit.count}
                    </span>
                  </span>
                  <span className="search-result-meta">{hitMeta(hit)}</span>
                  <span className="search-result-snippet">
                    {highlightSegments(hit.snippet, query, exact).map((segment, index) =>
                      segment.match ? (
                        <mark key={index} className="search-match">
                          {segment.text}
                        </mark>
                      ) : (
                        segment.text
                      ),
                    )}
                  </span>
                </button>
              ))}
              {results.truncated ? (
                <p className="search-empty" data-testid="search-truncated">
                  Показаны первые {SEARCH_RESULT_LIMIT} результатов. Уточните запрос.
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
