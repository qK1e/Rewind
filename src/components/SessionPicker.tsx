import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionMeta } from '../core/model'
import { sessionOptionKey } from '../core/sessionLoader'
import { formatRelative } from '../lib/format'
import {
  ALL_PROJECTS,
  availableEnvironments,
  availableProjects,
  availableSources,
  defaultSessionCount,
  environmentCounts,
  environmentLabel,
  favoriteCount,
  filterSessions,
  groupSessions,
  projectCounts,
  projectLabel,
  sessionSourceLabel,
  sourceCounts,
  sourceLabel,
  subagentSessionCount,
  type SessionEnvironmentFilter,
  type SessionGroup,
  type SessionProjectFilter,
  type SessionSourceFilter,
} from '../lib/sessionList'

interface SessionPickerProps {
  sessions: SessionMeta[]
  isTauri: boolean
  loading: boolean
  sessionsLoading: boolean
  favorites: ReadonlySet<string>
  onToggleFavorite: (key: string) => void
  onDemo: () => void
  onOpenFile: () => void
  onSelectSession: (key: string) => void
  onRefreshSessions: () => void
}

type Row =
  | { kind: 'group'; key: string; label: string; count: number }
  | { kind: 'session'; key: string; session: SessionMeta }

interface PositionedRow {
  row: Row
  top: number
  height: number
}

const SESSION_ROW_HEIGHT = 56
const GROUP_ROW_HEIGHT = 32
const OVERSCAN = 8

function rowHeight(row: Row): number {
  return row.kind === 'session' ? SESSION_ROW_HEIGHT : GROUP_ROW_HEIGHT
}

function hiddenSubagentsLabel(count: number): string {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return `${count} субагент скрыт`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} субагента скрыто`
  }
  return `${count} субагентов скрыто`
}

function rowsForGroups(groups: SessionGroup[]): Row[] {
  const rows: Row[] = []
  for (const group of groups) {
    rows.push({
      kind: 'group',
      key: `group:${group.key}`,
      label: group.label,
      count: group.sessions.length,
    })
    for (const session of group.sessions) {
      rows.push({
        kind: 'session',
        key: sessionOptionKey(session),
        session,
      })
    }
  }
  return rows
}

function firstVisibleIndex(positions: PositionedRow[], top: number): number {
  let low = 0
  let high = positions.length
  while (low < high) {
    const middle = (low + high) >> 1
    const row = positions[middle]
    if (row.top + row.height < top) low = middle + 1
    else high = middle
  }
  return low
}

export function SessionPicker({
  sessions,
  isTauri,
  loading,
  sessionsLoading,
  favorites,
  onToggleFavorite,
  onDemo,
  onOpenFile,
  onSelectSession,
  onRefreshSessions,
}: SessionPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState<SessionSourceFilter>('all')
  const [environmentFilter, setEnvironmentFilter] =
    useState<SessionEnvironmentFilter>('all')
  const [includeSubagents, setIncludeSubagents] = useState(false)
  const [projectFilter, setProjectFilter] =
    useState<SessionProjectFilter>(ALL_PROJECTS)
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [active, setActive] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(420)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // Позиция прокрутки, которую нужно вернуть после завершения обновления.
  const scrollRestoreRef = useRef<number | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setSourceFilter('all')
    setEnvironmentFilter('all')
    setIncludeSubagents(false)
  }, [])

  const select = useCallback(
    (session: SessionMeta) => {
      close()
      onSelectSession(sessionOptionKey(session))
    },
    [close, onSelectSession],
  )

  const resetListing = () => {
    setActive(0)
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  const openPicker = () => {
    resetListing()
    setOpen(true)
  }

  const handleRefresh = useCallback(() => {
    if (sessionsLoading) return
    const list = listRef.current
    scrollRestoreRef.current = list ? list.scrollTop : scrollTop
    onRefreshSessions()
  }, [sessionsLoading, onRefreshSessions, scrollTop])

  const chooseSource = (source: SessionSourceFilter) => {
    setSourceFilter(source)
    resetListing()
  }

  const chooseEnvironment = (environment: SessionEnvironmentFilter) => {
    setEnvironmentFilter(environment)
    resetListing()
  }

  const toggleSubagents = () => {
    setIncludeSubagents((current) => !current)
    resetListing()
  }

  const chooseProject = (project: SessionProjectFilter) => {
    setProjectFilter(project)
    resetListing()
  }

  const toggleFavoritesOnly = () => {
    setFavoritesOnly((current) => !current)
    resetListing()
  }

  const resetFilters = () => {
    setQuery('')
    setSourceFilter('all')
    setEnvironmentFilter('all')
    setIncludeSubagents(false)
    setProjectFilter(ALL_PROJECTS)
    setFavoritesOnly(false)
    resetListing()
  }

  const visibleSessions = useMemo(
    () =>
      filterSessions(sessions, {
        query,
        source: sourceFilter,
        environment: environmentFilter,
        includeSubagents,
        project: projectFilter,
        favoritesOnly,
        favorites,
      }),
    [
      sessions,
      query,
      sourceFilter,
      environmentFilter,
      includeSubagents,
      projectFilter,
      favoritesOnly,
      favorites,
    ],
  )
  const groups = useMemo(() => groupSessions(visibleSessions), [visibleSessions])
  const rows = useMemo(() => rowsForGroups(groups), [groups])
  const layout = useMemo(() => {
    const positions: PositionedRow[] = []
    let top = 0
    for (const row of rows) {
      const height = rowHeight(row)
      positions.push({ row, top, height })
      top += height
    }
    return { positions, total: top }
  }, [rows])
  const sessionRowIndices = useMemo(
    () =>
      layout.positions.flatMap((position, index) =>
        position.row.kind === 'session' ? [index] : [],
      ),
    [layout],
  )
  const sessionIndexByKey = useMemo(() => {
    const result = new Map<string, number>()
    sessionRowIndices.forEach((positionIndex, ordinal) => {
      const row = layout.positions[positionIndex].row
      if (row.kind === 'session') result.set(row.key, ordinal)
    })
    return result
  }, [layout, sessionRowIndices])

  const activeSessionIndex =
    sessionRowIndices.length > 0
      ? Math.min(active, sessionRowIndices.length - 1)
      : -1
  const activeRow =
    activeSessionIndex >= 0 ? layout.positions[sessionRowIndices[activeSessionIndex]] : null
  const activeSession =
    activeRow?.row.kind === 'session' ? activeRow.row.session : null
  const activeKey = activeSession ? sessionOptionKey(activeSession) : null

  const sources = useMemo(() => availableSources(sessions), [sessions])
  const environments = useMemo(() => availableEnvironments(sessions), [sessions])
  const counts = useMemo(
    () =>
      sourceCounts(sessions, {
        query,
        source: 'all',
        environment: environmentFilter,
        includeSubagents,
        project: projectFilter,
        favoritesOnly,
        favorites,
      }),
    [
      sessions,
      query,
      environmentFilter,
      includeSubagents,
      projectFilter,
      favoritesOnly,
      favorites,
    ],
  )
  const envCounts = useMemo(
    () =>
      environmentCounts(sessions, {
        query,
        source: sourceFilter,
        environment: 'all',
        includeSubagents,
        project: projectFilter,
        favoritesOnly,
        favorites,
      }),
    [
      sessions,
      query,
      sourceFilter,
      includeSubagents,
      projectFilter,
      favoritesOnly,
      favorites,
    ],
  )
  const projects = useMemo(
    () =>
      availableProjects(sessions, {
        query,
        source: sourceFilter,
        environment: environmentFilter,
        includeSubagents,
        project: ALL_PROJECTS,
        favoritesOnly,
        favorites,
      }),
    [
      sessions,
      query,
      sourceFilter,
      environmentFilter,
      includeSubagents,
      favoritesOnly,
      favorites,
    ],
  )
  const projectsCounts = useMemo(
    () =>
      projectCounts(sessions, {
        query,
        source: sourceFilter,
        environment: environmentFilter,
        includeSubagents,
        project: ALL_PROJECTS,
        favoritesOnly,
        favorites,
      }),
    [
      sessions,
      query,
      sourceFilter,
      environmentFilter,
      includeSubagents,
      favoritesOnly,
      favorites,
    ],
  )
  const favoritesCount = useMemo(
    () =>
      favoriteCount(sessions, {
        query,
        source: sourceFilter,
        environment: environmentFilter,
        includeSubagents,
        project: projectFilter,
        favorites,
      }),
    [
      sessions,
      query,
      sourceFilter,
      environmentFilter,
      includeSubagents,
      projectFilter,
      favorites,
    ],
  )
  const allSourceCount = useMemo(
    () =>
      filterSessions(sessions, {
        query,
        source: 'all',
        environment: environmentFilter,
        includeSubagents,
        project: projectFilter,
        favoritesOnly,
        favorites,
      }).length,
    [
      sessions,
      query,
      environmentFilter,
      includeSubagents,
      projectFilter,
      favoritesOnly,
      favorites,
    ],
  )
  const allEnvironmentCount = useMemo(
    () =>
      filterSessions(sessions, {
        query,
        source: sourceFilter,
        environment: 'all',
        includeSubagents,
        project: projectFilter,
        favoritesOnly,
        favorites,
      }).length,
    [
      sessions,
      query,
      sourceFilter,
      includeSubagents,
      projectFilter,
      favoritesOnly,
      favorites,
    ],
  )
  const allProjectCount = useMemo(
    () =>
      filterSessions(sessions, {
        query,
        source: sourceFilter,
        environment: environmentFilter,
        includeSubagents,
        project: ALL_PROJECTS,
        favoritesOnly,
        favorites,
      }).length,
    [
      sessions,
      query,
      sourceFilter,
      environmentFilter,
      includeSubagents,
      favoritesOnly,
      favorites,
    ],
  )
  const subagentCount = useMemo(() => subagentSessionCount(sessions), [sessions])
  const defaultCount = useMemo(() => defaultSessionCount(sessions), [sessions])
  const listedTotal = includeSubagents ? sessions.length : defaultCount
  const subtitle =
    sessionsLoading && sessions.length === 0
      ? 'Загружаем сессии…'
      : sessions.length === 0
        ? 'Локальных сессий нет'
        : visibleSessions.length === listedTotal
          ? `${listedTotal} локальных сессий${
              subagentCount > 0 && !includeSubagents
                ? ` · ${hiddenSubagentsLabel(subagentCount)}`
                : ''
            }`
          : `${visibleSessions.length} из ${listedTotal} сессий`

  useEffect(() => {
    if (!open) return
    const list = listRef.current
    if (!list) return
    const update = () => setViewportHeight(list.clientHeight || 420)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(list)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => searchRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open || activeSessionIndex < 0) return
    const list = listRef.current
    const position = layout.positions[sessionRowIndices[activeSessionIndex]]
    if (!list || !position) return
    const bottom = position.top + position.height
    if (position.top < list.scrollTop) {
      list.scrollTop = position.top
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight
    }
  }, [open, activeSessionIndex, layout, sessionRowIndices])

  // Обновление списка не должно менять положение прокрутки: возвращаем её после
  // завершения чтения. Эффект объявлен после автопрокрутки к активной строке,
  // чтобы восстановление шло последним.
  useEffect(() => {
    if (sessionsLoading) return
    const target = scrollRestoreRef.current
    if (target === null) return
    scrollRestoreRef.current = null
    const list = listRef.current
    if (!list) return
    list.scrollTop = target
    setScrollTop(target)
  }, [sessionsLoading])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setActive((current) =>
          Math.max(
            0,
            Math.min(
              current + direction,
              Math.max(sessionRowIndices.length - 1, 0),
            ),
          ),
        )
        return
      }
      if (event.key === 'Enter' && activeSession) {
        if (
          event.target instanceof Element &&
          event.target.closest('.session-favorite')
        ) {
          return
        }
        event.preventDefault()
        select(activeSession)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, close, select, activeSession, sessionRowIndices.length])

  const visiblePositions = useMemo(() => {
    if (layout.positions.length === 0) return []
    const startTop = Math.max(0, scrollTop - viewportHeight)
    const endTop = scrollTop + viewportHeight * 2
    const start = Math.max(0, firstVisibleIndex(layout.positions, startTop) - OVERSCAN)
    const end = Math.min(
      layout.positions.length,
      firstVisibleIndex(layout.positions, endTop) + OVERSCAN,
    )
    return layout.positions.slice(start, end)
  }, [layout, scrollTop, viewportHeight])

  let emptyState = null
  if (visibleSessions.length === 0) {
    if (sessionsLoading && sessions.length === 0) {
      emptyState = (
        <div className="session-empty" data-testid="sessions-loading">
          <span className="session-spinner" aria-hidden="true" />
          <strong>Загружаем сессии…</strong>
          <p>Читаем локальные сессии opencode и Codex. Это может занять несколько секунд.</p>
        </div>
      )
    } else if (sessions.length === 0) {
      emptyState = (
        <div className="session-empty">
          <strong>Локальных сессий нет</strong>
          <p>Откройте файл сессии или запустите демо-пример.</p>
          <div className="session-empty-actions">
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                close()
                onOpenFile()
              }}
            >
              Открыть файл…
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                close()
                onDemo()
              }}
            >
              Демо
            </button>
          </div>
        </div>
      )
    } else {
      emptyState = (
        <div className="session-empty">
          <strong>Ничего не найдено</strong>
          <p>{query ? `По запросу «${query}» нет сессий.` : 'Под фильтры не подошла ни одна сессия.'}</p>
          <button
            type="button"
            className="ghost-button"
            onClick={resetFilters}
          >
            Сбросить фильтры
          </button>
        </div>
      )
    }
  }

  return (
    <div className="session-picker" role="group" aria-label="Выбор сессии">
      <button
        type="button"
        className="ghost-button"
        onClick={onDemo}
        disabled={loading}
        data-testid="load-demo"
      >
        Демо
      </button>

      {isTauri ? (
        <>
          <button
            type="button"
            className="ghost-button session-trigger"
            onClick={openPicker}
            disabled={loading}
            data-testid="open-sessions"
            aria-busy={sessionsLoading}
          >
            {sessionsLoading && sessions.length === 0
              ? 'Сессии…'
              : `Сессии${defaultCount > 0 ? ` (${defaultCount})` : ''}`}
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={onOpenFile}
            disabled={loading}
            data-testid="open-session-file"
          >
            Открыть файл…
          </button>
        </>
      ) : (
        <span className="runtime-hint">
          Браузерный режим: доступен только демо-пример. Локальные сессии — в Tauri.
        </span>
      )}

      {open ? (
        <div
          className="session-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close()
          }}
        >
          <div
            className="session-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Выбор сессии"
          >
            <div className="session-modal-header">
              <div>
                <h2>Сессии</h2>
                <span className="session-modal-subtitle">
                  {subtitle}
                </span>
              </div>
              <div className="session-modal-actions">
                {sessionsLoading && sessions.length > 0 ? (
                  <span
                    className="session-refreshing"
                    data-testid="sessions-refreshing"
                    role="status"
                  >
                    <span className="session-spinner session-spinner-inline" aria-hidden="true" />
                    Обновляем…
                  </span>
                ) : null}
                <button
                  type="button"
                  className="session-refresh"
                  onClick={handleRefresh}
                  disabled={sessionsLoading}
                  aria-label="Обновить список сессий"
                  title="Обновить список сессий"
                  data-testid="refresh-sessions"
                >
                  <span aria-hidden="true">⟳</span>
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={close}
                  aria-label="Закрыть"
                >
                  ×
                </button>
              </div>
            </div>

            <input
              ref={searchRef}
              className="session-search"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                resetListing()
              }}
              placeholder="Поиск по названию или пути…"
              aria-label="Поиск по сессиям"
              autoComplete="off"
            />

            <div className="session-filters">
              <div className="session-filter-row">
                <span className="session-filter-label">Источник</span>
                <button
                  type="button"
                  className={`session-chip${sourceFilter === 'all' ? ' active' : ''}`}
                  onClick={() => chooseSource('all')}
                >
                  Все <span>{allSourceCount}</span>
                </button>
                {sources.map((source) => (
                  <button
                    key={source}
                    type="button"
                    className={`session-chip${sourceFilter === source ? ' active' : ''}`}
                    onClick={() => chooseSource(source)}
                  >
                    {sourceLabel(source)} <span>{counts[source]}</span>
                  </button>
                ))}
              </div>

              {environments.length > 0 ? (
                <div className="session-filter-row">
                  <span className="session-filter-label">Окружение</span>
                  <button
                    type="button"
                    className={`session-chip${environmentFilter === 'all' ? ' active' : ''}`}
                    onClick={() => chooseEnvironment('all')}
                  >
                    Все <span>{allEnvironmentCount}</span>
                  </button>
                  {environments.map((environment) => (
                    <button
                      key={environment}
                      type="button"
                      className={`session-chip${environmentFilter === environment ? ' active' : ''}`}
                      onClick={() => chooseEnvironment(environment)}
                    >
                      {environmentLabel(environment)}{' '}
                      <span>{envCounts[environment] ?? 0}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {subagentCount > 0 ? (
                <div className="session-filter-row">
                  <span className="session-filter-label">Субагенты</span>
                  <button
                    type="button"
                    className={`session-chip${includeSubagents ? ' active' : ''}`}
                    onClick={toggleSubagents}
                  >
                    {includeSubagents ? 'Показаны' : 'Скрыты'}{' '}
                    <span>{subagentCount}</span>
                  </button>
                </div>
              ) : null}

              <div className="session-filter-row">
                <span className="session-filter-label">Избранное</span>
                <button
                  type="button"
                  className={`session-chip${favoritesOnly ? ' active' : ''}`}
                  onClick={toggleFavoritesOnly}
                  aria-pressed={favoritesOnly}
                >
                  Избранное <span>{favoritesCount}</span>
                </button>
              </div>

              {projects.length > 0 ? (
                <div className="session-filter-row">
                  <span className="session-filter-label">Проект</span>
                  <select
                    className="session-project-select"
                    aria-label="Фильтр по проекту"
                    value={projectFilter}
                    title={
                      projectFilter === ALL_PROJECTS
                        ? undefined
                        : projectLabel(projectFilter)
                    }
                    onChange={(event) => chooseProject(event.target.value)}
                  >
                    <option value={ALL_PROJECTS}>
                      Все проекты ({allProjectCount})
                    </option>
                    {projects.map((project) => (
                      <option key={project} value={project}>
                        {projectLabel(project)} ({projectsCounts[project] ?? 0})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            <div
              className="session-list"
              ref={listRef}
              onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            >
              {emptyState ?? (
                <div
                  className="session-list-inner"
                  style={{ height: layout.total }}
                >
                  {visiblePositions.map(({ row, top, height }) =>
                    row.kind === 'group' ? (
                      <div
                        key={row.key}
                        className="session-group"
                        style={{ top, height }}
                      >
                        <span>{row.label}</span>
                        <span className="session-group-count">{row.count}</span>
                      </div>
                    ) : (
                      <div
                        key={row.key}
                        className="session-row-wrap"
                        style={{ top, height }}
                      >
                        <button
                          type="button"
                          className={`session-row${row.key === activeKey ? ' active' : ''}`}
                          onClick={() => select(row.session)}
                          onMouseEnter={() =>
                            setActive(sessionIndexByKey.get(row.key) ?? 0)
                          }
                        >
                          <span className="session-row-title" title={row.session.title}>
                            {row.session.title}
                          </span>
                          <span className="session-row-meta">
                            <span className="session-badge">
                              {sessionSourceLabel(row.session)}
                            </span>
                            {row.session.agent ? (
                              <span className="session-badge agent">
                                {row.session.agent.path ??
                                  row.session.agent.nickname ??
                                  'субагент'}
                              </span>
                            ) : null}
                            {row.session.directory ? (
                              <span className="session-row-directory">
                                {row.session.directory}
                              </span>
                            ) : null}
                            <span className="session-row-time">
                              {formatRelative(row.session.updatedAt)}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`session-favorite${favorites.has(row.key) ? ' active' : ''}`}
                          aria-pressed={favorites.has(row.key)}
                          aria-label={
                            favorites.has(row.key)
                              ? 'Убрать из избранного'
                              : 'В избранное'
                          }
                          title={
                            favorites.has(row.key)
                              ? 'Убрать из избранного'
                              : 'В избранное'
                          }
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            onToggleFavorite(row.key)
                          }}
                        >
                          <span aria-hidden="true">
                            {favorites.has(row.key) ? '★' : '☆'}
                          </span>
                        </button>
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>

            <div className="session-modal-footer">
              <span>
                ↑/↓ — выбор, Enter — открыть, Esc — закрыть
              </span>
              <span>
                {sessionsLoading && sessions.length === 0
                  ? 'Загружаем сессии…'
                  : visibleSessions.length < listedTotal
                    ? `${visibleSessions.length} из ${listedTotal}`
                    : `${listedTotal} сессий`}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
