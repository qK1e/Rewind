import type { SessionMeta, SessionModel, SessionSource } from '../core/model'

export type SessionSourceFilter = SessionSource | 'all'
export type SessionEnvironmentFilter = 'all' | 'local' | 'windows' | `wsl:${string}`

/** `all` снимает фильтр, остальные значения — ключи проектов и `none`. */
export type SessionProjectFilter = 'all' | string

export const ALL_PROJECTS: SessionProjectFilter = 'all'
export const NO_PROJECT = 'none'

export interface SessionFilters {
  query: string
  source: SessionSourceFilter
  environment: SessionEnvironmentFilter
  includeSubagents?: boolean
  project?: SessionProjectFilter
  favoritesOnly?: boolean
  favorites?: ReadonlySet<string>
}

export interface SessionGroup {
  key: string
  label: string
  sessions: SessionMeta[]
}

const SOURCE_ORDER: SessionSource[] = ['opencode', 'codex', 'claude', 'generic']
const SOURCE_LABELS: Record<SessionSource, string> = {
  opencode: 'opencode',
  codex: 'Codex',
  claude: 'Claude Code',
  generic: 'JSON',
}

export function sourceLabel(source: SessionSource): string {
  return SOURCE_LABELS[source]
}

export function environmentKey(session: SessionMeta): SessionEnvironmentFilter {
  if (session.source !== 'codex' || !session.origin) return 'local'
  if (session.origin.platform === 'windows') return 'windows'
  return `wsl:${session.origin.distro || 'wsl'}`
}

export function environmentLabel(environment: SessionEnvironmentFilter): string {
  if (environment === 'all') return 'Все'
  if (environment === 'local') return 'Локально'
  if (environment === 'windows') return 'Windows'
  return environment.slice('wsl:'.length)
}

export function originLabel(session: SessionMeta): string {
  if (session.origin?.platform !== 'wsl') return ''
  return `WSL ${session.origin.distro ?? ''}`.trim()
}

export function sessionSourceLabel(session: SessionMeta): string {
  if (session.source !== 'codex') return session.source
  if (session.origin?.platform === 'windows') return 'codex · Windows'
  if (session.origin?.platform === 'wsl') {
    return `codex · ${originLabel(session) || 'WSL'}`
  }
  return 'codex'
}

/** Подпись одной модели: `id (provider)`, провайдер необязателен. */
function modelText(model: SessionModel): string {
  return model.provider ? `${model.id} (${model.provider})` : model.id
}

/** Модели сессии: `models`, иначе одна `model`, иначе пусто. */
export function sessionModels(session: SessionMeta): SessionModel[] {
  if (session.models && session.models.length > 0) return session.models
  return session.model ? [session.model] : []
}

/** Сколько моделей показывать в цепочке до сокращения. */
const MODEL_CHAIN_LIMIT = 3

/** Подпись модели сессии для шапки; пустая строка, если модель неизвестна. */
export function sessionModelLabel(session: SessionMeta): string {
  const models = sessionModels(session)
  if (models.length === 0) return ''
  if (models.length === 1) return modelText(models[0])
  const shown = models
    .slice(0, MODEL_CHAIN_LIMIT)
    .map((model) => model.id)
    .join(' → ')
  const rest = models.length - MODEL_CHAIN_LIMIT
  return rest > 0 ? `${shown} +${rest}` : shown
}

/** Подсказка с полным списком моделей, по строке на модель; пусто при одной модели. */
export function sessionModelTitle(session: SessionMeta): string {
  const models = sessionModels(session)
  if (models.length < 2) return ''
  return models.map(modelText).join('\n')
}

export function groupLabel(session: SessionMeta): string {
  if (session.source !== 'codex') return SOURCE_LABELS[session.source]
  const environment = environmentKey(session)
  if (environment === 'windows') return 'Codex · Windows'
  if (environment.startsWith('wsl:')) {
    return `Codex · ${environmentLabel(environment)}`
  }
  return 'Codex'
}

export function groupKey(session: SessionMeta): string {
  return `${session.source}:${environmentKey(session)}`
}

export function sessionKey(session: SessionMeta): string {
  return `${session.source}:${session.id}`
}

export function matchesQuery(session: SessionMeta, query: string): boolean {
  const needle = normalizeSessionPath(query).toLowerCase()
  if (!needle) return true
  return (
    session.title.toLowerCase().includes(needle) ||
    normalizeSessionPath(session.directory ?? '')
      .toLowerCase()
      .includes(needle)
  )
}

/**
 * Убирает служебный verbatim-префикс Windows и приводит пути диска
 * к виду `C:/...`. Повторяет нормализацию Rust-слоя для поиска
 * и данных из старых источников.
 */
export function normalizeSessionPath(path: string): string {
  const trimmed = path.trim()
  if (!trimmed) return ''

  let stripped = trimmed
  if (stripped.toLowerCase().startsWith('\\\\?\\unc\\')) {
    stripped = `\\\\${stripped.slice(8)}`
  } else if (stripped.startsWith('\\\\?\\') || stripped.startsWith('\\\\.\\')) {
    stripped = stripped.slice(4)
  }

  if (/^[a-zA-Z]:[\\/]/.test(stripped)) {
    return stripped.replace(/\\/g, '/')
  }
  return stripped
}

function trimTrailingSeparators(path: string): string {
  let result = path
  while (result.length > 1 && /[\\/]$/.test(result)) {
    if (/^[a-zA-Z]:[\\/]$/.test(result)) break
    result = result.slice(0, -1)
  }
  return result
}

function compareProjectKeys(left: string, right: string): number {
  if (left === NO_PROJECT) return right === NO_PROJECT ? 0 : 1
  if (right === NO_PROJECT) return -1
  return left.localeCompare(right)
}

/**
 * Ключ проекта — нормализованная рабочая директория без завершающего
 * разделителя. Сессии без директории получают отдельный ключ `none`.
 */
export function projectKey(session: SessionMeta): string {
  const normalized = trimTrailingSeparators(
    normalizeSessionPath(session.directory ?? ''),
  )
  return normalized || NO_PROJECT
}

export function projectLabel(project: string): string {
  return project === NO_PROJECT ? 'Без проекта' : project
}

export function defaultSessionCount(sessions: SessionMeta[]): number {
  return sessions.reduce((count, session) => count + (session.agent ? 0 : 1), 0)
}

export function subagentSessionCount(sessions: SessionMeta[]): number {
  return sessions.length - defaultSessionCount(sessions)
}

interface FilterSubject {
  ignoreProject?: boolean
  ignoreFavorites?: boolean
}

function matchesSharedFilters(
  session: SessionMeta,
  filters: SessionFilters,
  subject: FilterSubject = {},
): boolean {
  if (filters.includeSubagents !== true && session.agent) return false
  if (!matchesQuery(session, filters.query)) return false
  if (
    !subject.ignoreProject &&
    filters.project !== undefined &&
    filters.project !== ALL_PROJECTS &&
    projectKey(session) !== filters.project
  ) {
    return false
  }
  if (
    !subject.ignoreFavorites &&
    filters.favoritesOnly === true &&
    !filters.favorites?.has(sessionKey(session))
  ) {
    return false
  }
  return true
}

export function filterSessions(sessions: SessionMeta[], filters: SessionFilters): SessionMeta[] {
  return sessions.filter((session) => {
    if (filters.source !== 'all' && session.source !== filters.source) return false
    if (
      filters.environment !== 'all' &&
      environmentKey(session) !== filters.environment
    ) {
      return false
    }
    return matchesSharedFilters(session, filters)
  })
}

function groupOrder(key: string): number {
  if (key.startsWith('opencode:')) return 0
  if (key.startsWith('codex:windows')) return 1
  if (key.startsWith('codex:wsl:')) return 2
  if (key.startsWith('claude:')) return 3
  return 4
}

export function groupSessions(sessions: SessionMeta[]): SessionGroup[] {
  const groups = new Map<string, SessionGroup>()
  for (const session of sessions) {
    const key = groupKey(session)
    const group = groups.get(key) ?? {
      key,
      label: groupLabel(session),
      sessions: [],
    }
    group.sessions.push(session)
    groups.set(key, group)
  }

  const result = [...groups.values()]
  for (const group of result) {
    group.sessions.sort((left, right) => {
      const byTime = (right.updatedAt ?? 0) - (left.updatedAt ?? 0)
      return byTime !== 0 ? byTime : left.title.localeCompare(right.title)
    })
  }

  return result.sort((left, right) => {
    const byOrder = groupOrder(left.key) - groupOrder(right.key)
    return byOrder !== 0 ? byOrder : left.label.localeCompare(right.label)
  })
}

export function availableSources(sessions: SessionMeta[]): SessionSource[] {
  const present = new Set(sessions.map((session) => session.source))
  return SOURCE_ORDER.filter((source) => present.has(source))
}

export function availableEnvironments(
  sessions: SessionMeta[],
): SessionEnvironmentFilter[] {
  const present = new Set(sessions.map(environmentKey))
  const result: SessionEnvironmentFilter[] = []
  if (present.has('windows')) result.push('windows')
  result.push(
    ...[...present]
      .filter(
        (key): key is `wsl:${string}` =>
          key !== 'windows' && key !== 'local' && key.startsWith('wsl:'),
      )
      .sort(),
  )
  if (present.has('local')) result.push('local')
  return result
}

export function sourceCounts(
  sessions: SessionMeta[],
  filters: SessionFilters,
): Record<SessionSource, number> {
  const counts: Record<SessionSource, number> = {
    opencode: 0,
    codex: 0,
    claude: 0,
    generic: 0,
  }
  for (const session of sessions) {
    if (!matchesSharedFilters(session, filters)) continue
    if (
      filters.environment !== 'all' &&
      environmentKey(session) !== filters.environment
    ) {
      continue
    }
    counts[session.source] += 1
  }
  return counts
}

export function environmentCounts(
  sessions: SessionMeta[],
  filters: SessionFilters,
): Partial<Record<SessionEnvironmentFilter, number>> {
  const counts: Partial<Record<SessionEnvironmentFilter, number>> = {}
  for (const session of sessions) {
    if (filters.source !== 'all' && session.source !== filters.source) continue
    if (!matchesSharedFilters(session, filters)) continue
    const key = environmentKey(session)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

export function availableProjects(
  sessions: SessionMeta[],
  filters: SessionFilters,
): string[] {
  const present = new Set<string>()
  for (const session of sessions) {
    if (filters.source !== 'all' && session.source !== filters.source) continue
    if (
      filters.environment !== 'all' &&
      environmentKey(session) !== filters.environment
    ) {
      continue
    }
    if (!matchesSharedFilters(session, filters, { ignoreProject: true })) continue
    present.add(projectKey(session))
  }
  return [...present].sort(compareProjectKeys)
}

export function projectCounts(
  sessions: SessionMeta[],
  filters: SessionFilters,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const session of sessions) {
    if (filters.source !== 'all' && session.source !== filters.source) continue
    if (
      filters.environment !== 'all' &&
      environmentKey(session) !== filters.environment
    ) {
      continue
    }
    if (!matchesSharedFilters(session, filters, { ignoreProject: true })) continue
    const key = projectKey(session)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

export function favoriteCount(
  sessions: SessionMeta[],
  filters: SessionFilters,
): number {
  let count = 0
  for (const session of sessions) {
    if (filters.source !== 'all' && session.source !== filters.source) continue
    if (
      filters.environment !== 'all' &&
      environmentKey(session) !== filters.environment
    ) {
      continue
    }
    if (!matchesSharedFilters(session, filters, { ignoreFavorites: true })) continue
    if (!filters.favorites?.has(sessionKey(session))) continue
    count += 1
  }
  return count
}
