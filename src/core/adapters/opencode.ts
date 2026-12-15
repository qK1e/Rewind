import {
  asNumber,
  asOptionalString,
  asString,
  collectSessionModels,
  isRecord,
  SESSION_FORMAT_VERSION,
  usageHasValues,
  type FileDeltaKind,
  type Session,
  type SessionEvent,
  type SessionModelEntry,
  type SessionUsage,
  type ToolCall,
  type ToolPatch,
  type ToolStatus,
} from '../model'
import { normalizePath } from '../engine/virtualFs'
import { mapTool } from './tools'

export interface OpencodeRawMessage {
  id: string
  /** Тип сообщения v2: `user`, `assistant`, … Для устаревшей схемы отсутствует. */
  type?: string
  time_created: number
  data: unknown
}

export interface OpencodeRawPart extends OpencodeRawMessage {
  message_id: string
}

export interface OpencodeRawSessionDetail {
  id: string
  project_id?: string
  title?: string
  directory?: string
  time_created?: number
  time_updated?: number
  /** Итоговый расход v2; приходит только из `session_v2`. */
  tokens_input?: number
  tokens_output?: number
  tokens_reasoning?: number
  tokens_cache_read?: number
  tokens_cache_write?: number
  cost?: number
}

/** Переключение рабочей директории сессии v2 (`location-switched`). */
export interface OpencodeLocationSwitch {
  time: number
  from: string
  to: string
}

export interface OpencodeRawSession {
  /** Схема БД, из которой прочитана сессия. */
  schema?: 'v1' | 'v2'
  session: OpencodeRawSessionDetail
  messages: OpencodeRawMessage[]
  parts: OpencodeRawPart[]
  /** Хронология переключений рабочей директории; приходит только для v2. */
  locations?: OpencodeLocationSwitch[]
}

export interface OpencodeSnapshotStep {
  eventId: string
  beforeTree: string
  afterTree: string
  files: string[]
  /** Рабочая директория шага, если она отличается от `plan.worktree`. */
  worktree?: string
}

export interface OpencodeSnapshotPlan {
  projectId: string
  worktree: string
  steps: OpencodeSnapshotStep[]
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function isAbsolutePath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('//') || path.startsWith('/')
}

export function resolveSessionPath(path: string, directory?: string): string {
  const normalized = normalizePath(path)
  if (!normalized || !directory || isAbsolutePath(normalized)) return normalized
  return normalizePath(`${directory}/${normalized}`)
}

/** Переключения рабочей директории в хронологическом порядке. */
export function locationTimeline(raw: OpencodeRawSession): OpencodeLocationSwitch[] {
  const entries = raw.locations ?? []
  return entries
    .filter((entry) => typeof entry.to === 'string' && entry.to.length > 0)
    .map((entry) => ({ ...entry, time: asNumber(entry.time) }))
    .sort((a, b) => a.time - b.time)
}

/**
 * Рабочая директория сессии на момент `timestamp`: последнее переключение
 * с `time <= timestamp`, иначе `from` первого переключения или директория сессии.
 */
export function directoryAt(
  raw: OpencodeRawSession,
  timestamp: number,
): string | undefined {
  const fallback = raw.session.directory
  const switches = locationTimeline(raw)
  if (switches.length === 0) return fallback

  let directory = switches[0].from || fallback
  for (const entry of switches) {
    if (entry.time > timestamp) break
    directory = entry.to || directory
  }
  return directory || fallback
}

function resolveToolPath(tool: ToolCall, directory?: string): ToolCall {
  switch (tool.name) {
    case 'write_file':
    case 'edit_file':
    case 'read_file':
    case 'list_files':
      return { ...tool, path: resolveSessionPath(tool.path, directory) }
    case 'search':
      return tool.path ? { ...tool, path: resolveSessionPath(tool.path, directory) } : tool
    default:
      return tool
  }
}

function toolStatus(value: unknown): ToolStatus {
  if (value === 'error' || value === 'failed') return 'error'
  if (value === 'completed' || value === 'success') return 'completed'
  return 'pending'
}

function contentText(value: unknown): string | undefined {
  if (!Array.isArray(value)) return undefined
  const text = value
    .filter(isRecord)
    .map((item) => asOptionalString(item.text) ?? '')
    .filter(Boolean)
    .join('\n')
  return text || undefined
}

function toolOutput(
  state: Record<string, unknown>,
  metadata: Record<string, unknown>,
): string | undefined {
  return (
    asOptionalString(state.output) ??
    asOptionalString(metadata.output) ??
    contentText(state.content)
  )
}

function patchKind(value: unknown): FileDeltaKind | undefined {
  if (value === 'added' || value === 'created' || value === 'add') return 'create'
  if (value === 'deleted' || value === 'delete' || value === 'removed') {
    return 'delete'
  }
  if (value === 'modified' || value === 'modify' || value === 'update') return 'modify'
  return undefined
}

/** Патчи v2 из `state.metadata.files[]`; записи без непустого diff'а пропускаются. */
function metadataPatchChanges(
  metadata: Record<string, unknown>,
  directory?: string,
): ToolPatch[] {
  if (!Array.isArray(metadata.files)) return []

  const changes: ToolPatch[] = []
  for (const entry of metadata.files) {
    if (!isRecord(entry)) continue
    const file = asOptionalString(entry.file)
    const diff = asOptionalString(entry.patch)
    if (!file || !diff?.trim()) continue
    changes.push({
      path: resolveSessionPath(file, directory),
      diff,
      kind: patchKind(entry.status),
    })
  }
  return changes
}

function readToolEvent(part: OpencodeRawPart, directory?: string): SessionEvent | null {
  const data = part.data
  if (!isRecord(data)) return null

  const state = isRecord(data.state) ? data.state : {}
  const toolName = asString(data.tool) || asString(data.name, 'unknown')
  const partTime = isRecord(data.time) ? data.time : {}
  const stateTime = isRecord(state.time) ? state.time : {}
  const metadata = isRecord(state.metadata) ? state.metadata : {}
  const filediff = isRecord(metadata.filediff) ? metadata.filediff : {}
  const start = asNumber(stateTime.start, asNumber(partTime.created, part.time_created))
  const end = asNumber(
    stateTime.end,
    asNumber(partTime.completed, asNumber(partTime.ran, start)),
  )
  const status = toolStatus(state.status)

  let tool = resolveToolPath(mapTool(toolName, state.input), directory)
  if (tool.name === 'read_file') {
    const display = isRecord(metadata.display) ? metadata.display : {}
    const text = asOptionalString(display.text)
    const lineStart = asNumber(display.lineStart, 1)
    const lineEnd = asNumber(display.lineEnd, Number.MAX_SAFE_INTEGER)
    const totalLines = asNumber(display.totalLines, lineEnd)
    const isFullFile =
      display.type === 'file' &&
      metadata.truncated !== true &&
      text !== undefined &&
      lineStart <= 1 &&
      lineEnd >= totalLines
    if (isFullFile) tool = { ...tool, content: text }
  }

  const patchChanges = metadataPatchChanges(metadata, directory)
  const patch =
    asOptionalString(filediff.patch) ??
    (patchChanges.length > 0
      ? patchChanges.map((change) => change.diff).join('\n')
      : undefined)

  return {
    kind: 'tool',
    id: part.id,
    ts: start,
    callId: asString(data.callID, asString(data.id, part.id)),
    tool,
    status,
    output: tool.name === 'read_file' ? undefined : toolOutput(state, metadata),
    patch,
    patchChanges: patchChanges.length > 0 ? patchChanges : undefined,
    isError: status === 'error',
    durationMs: Math.max(0, end - start),
  }
}

function messageData(message: OpencodeRawMessage): Record<string, unknown> {
  return isRecord(message.data) ? message.data : {}
}

function isV2(raw: OpencodeRawSession): boolean {
  return raw.schema === 'v2'
}

/**
 * Модели ходов v2 в порядке появления. opencode хранит модель в
 * `session_message.data.model` (`{ id, providerID }`) ассистентских сообщений;
 * сообщения отсортированы по времени, поэтому первое появление задаёт порядок.
 */
function modelEntriesFromMessages(
  messages: ReadonlyArray<OpencodeRawMessage>,
): SessionModelEntry[] {
  const entries: SessionModelEntry[] = []
  for (const message of messages) {
    if (message.type !== 'assistant') continue
    const data = messageData(message)
    const value = data.model
    if (!isRecord(value)) continue
    const id = asOptionalString(value.id)
    if (!id) continue
    const provider = asOptionalString(value.providerID)
    entries.push({
      ts: message.time_created,
      model: provider ? { id, provider } : { id },
    })
  }
  return entries
}

/**
 * Итог расхода v2 из `session_v2`. Поля приходят только для v2-схемы; пустой
 * расход (все нули) не возвращается.
 */
function usageFromSessionDetail(detail: OpencodeRawSessionDetail): SessionUsage | undefined {
  const usage: SessionUsage = {}
  const put = (key: keyof SessionUsage, value: number | undefined) => {
    if (typeof value === 'number' && Number.isFinite(value)) usage[key] = value
  }
  put('inputTokens', detail.tokens_input)
  put('outputTokens', detail.tokens_output)
  put('reasoningTokens', detail.tokens_reasoning)
  put('cacheReadTokens', detail.tokens_cache_read)
  put('cacheWriteTokens', detail.tokens_cache_write)
  put('cost', detail.cost)
  return usageHasValues(usage) ? usage : undefined
}

/** Стоимость и токены одного хода из `session_message.data` (v2). */
function usageFromTurn(data: Record<string, unknown>): SessionUsage | undefined {
  const tokens = isRecord(data.tokens) ? data.tokens : undefined
  const cache = tokens && isRecord(tokens.cache) ? tokens.cache : undefined
  const usage: SessionUsage = {}
  const put = (key: keyof SessionUsage, value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) usage[key] = value
  }
  if (tokens) {
    put('inputTokens', tokens.input)
    put('outputTokens', tokens.output)
    put('reasoningTokens', tokens.reasoning)
  }
  if (cache) {
    put('cacheReadTokens', cache.read)
    put('cacheWriteTokens', cache.write)
  }
  put('cost', data.cost)
  return usageHasValues(usage) ? usage : undefined
}

/** Длительность сессии как размах событий: от первого до последнего. */
function durationFromEvents(events: SessionEvent[]): number | undefined {
  const timestamps = events
    .map((event) => event.ts)
    .filter((ts) => Number.isFinite(ts) && ts > 0)
  if (timestamps.length < 2) return undefined
  const span = Math.max(...timestamps) - Math.min(...timestamps)
  return span > 0 ? span : undefined
}

function sortParts(parts: OpencodeRawPart[]): OpencodeRawPart[] {
  return [...parts].sort(
    (a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id),
  )
}

/** Разворачивает `session_message.data.content` старых v2-сессий в псевдо-части. */
function inlineParts(message: OpencodeRawMessage, data: Record<string, unknown>): OpencodeRawPart[] {
  if (!Array.isArray(data.content)) return []
  return data.content.flatMap((item, index) => {
    if (!isRecord(item)) return []
    const time = isRecord(item.time) ? item.time : {}
    return [
      {
        id: asOptionalString(item.id) ?? `${message.id}:${index}`,
        message_id: message.id,
        time_created: asNumber(time.created, message.time_created),
        data: item,
      },
    ]
  })
}

function partsForMessage(
  raw: OpencodeRawSession,
  message: OpencodeRawMessage,
  partsByMessage: Map<string, OpencodeRawPart[]>,
): OpencodeRawPart[] {
  const stored = partsByMessage.get(message.id)
  if (stored && stored.length > 0) return stored
  if (!isV2(raw)) return []
  return inlineParts(message, messageData(message))
}

function partIsVisible(part: OpencodeRawPart): boolean {
  const data = isRecord(part.data) ? part.data : {}
  const type = asString(data.type)
  if (type === 'text' || type === 'reasoning') return Boolean(asString(data.text))
  return type === 'tool'
}

export function parseOpencodeSession(raw: OpencodeRawSession): Session {
  const v2 = isV2(raw)
  const partsByMessage = new Map<string, OpencodeRawPart[]>()
  for (const part of raw.parts) {
    const list = partsByMessage.get(part.message_id)
    if (list) list.push(part)
    else partsByMessage.set(part.message_id, [part])
  }

  const messages = [...raw.messages]
    .filter((message) => !v2 || message.type === 'user' || message.type === 'assistant')
    .sort((a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id))

  const events: SessionEvent[] = []

  for (const message of messages) {
    const data = messageData(message)

    if (v2 && message.type === 'user') {
      const text = asString(data.text)
      if (!text) continue
      const time = isRecord(data.time) ? data.time : {}
      events.push({
        kind: 'user_message',
        id: message.id,
        ts: asNumber(time.created, message.time_created),
        text,
      })
      continue
    }

    const role = v2 ? 'assistant' : asString(data.role)
    const parts = sortParts(partsForMessage(raw, message, partsByMessage))
    const turnUsage = v2 && role !== 'user' ? usageFromTurn(data) : undefined
    const turnStart = events.length

    for (const part of parts) {
      const partData = isRecord(part.data) ? part.data : {}
      const type = asString(partData.type)

      if (type === 'text') {
        const text = asString(partData.text)
        if (!text) continue
        events.push({
          kind: role === 'user' ? 'user_message' : 'assistant_message',
          id: part.id,
          ts: part.time_created,
          text,
        })
        continue
      }

      if (type === 'reasoning') {
        const text = asString(partData.text)
        if (!text) continue
        events.push({ kind: 'reasoning', id: part.id, ts: part.time_created, text })
        continue
      }

      if (type === 'tool') {
        const event = readToolEvent(part, directoryAt(raw, part.time_created))
        if (event) events.push(event)
      }
    }

    if (turnUsage && events.length > turnStart) {
      events[events.length - 1].usage = turnUsage
    }
  }

  events.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id))

  const firstUser = events.find((event) => event.kind === 'user_message')
  const fallbackTitle =
    firstUser && firstUser.kind === 'user_message'
      ? firstUser.text.split('\n')[0].slice(0, 80)
      : 'Untitled session'
  const { model, models, modelSwitches } = collectSessionModels(
    modelEntriesFromMessages(messages),
  )
  const usage = usageFromSessionDetail(raw.session)
  const durationMs = durationFromEvents(events)

  return {
    version: SESSION_FORMAT_VERSION,
    id: raw.session.id,
    source: 'opencode',
    title: raw.session.title?.trim() || fallbackTitle,
    directory: raw.session.directory,
    createdAt: raw.session.time_created,
    updatedAt: raw.session.time_updated,
    events,
    ...(model ? { model } : {}),
    ...(models ? { models } : {}),
    ...(modelSwitches ? { modelSwitches } : {}),
    ...(usage ? { usage } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  }
}

interface SnapshotAccumulator {
  beforeTree: string | null
  afterTree: string | null
  files: string[]
  toolEventId: string | null
  lastEventId: string | null
}

function buildV1SnapshotSteps(raw: OpencodeRawSession): OpencodeSnapshotStep[] {
  const partsByMessage = new Map<string, OpencodeRawPart[]>()
  for (const part of raw.parts) {
    const list = partsByMessage.get(part.message_id)
    if (list) list.push(part)
    else partsByMessage.set(part.message_id, [part])
  }

  const messages = [...raw.messages].sort(
    (a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id),
  )
  const steps: OpencodeSnapshotStep[] = []
  let previousAfter: string | null = null

  for (const message of messages) {
    const parts = sortParts(partsByMessage.get(message.id) ?? [])
    let current: SnapshotAccumulator | null = null

    const ensure = (): SnapshotAccumulator => {
      current ??= {
        beforeTree: null,
        afterTree: null,
        files: [],
        toolEventId: null,
        lastEventId: null,
      }
      return current
    }

    const finalize = () => {
      const step = current
      if (!step) return
      const beforeTree = step.beforeTree ?? previousAfter
      const afterTree = step.afterTree
      const eventId = step.toolEventId ?? step.lastEventId
      if (beforeTree && afterTree && eventId && beforeTree !== afterTree) {
        steps.push({ eventId, beforeTree, afterTree, files: step.files })
      }
      if (afterTree) previousAfter = afterTree
      current = null
    }

    for (const part of parts) {
      const data = isRecord(part.data) ? part.data : {}
      const type = asString(data.type)

      if (type === 'step-start') {
        finalize()
        current = {
          beforeTree: asOptionalString(data.snapshot) ?? null,
          afterTree: null,
          files: [],
          toolEventId: null,
          lastEventId: null,
        }
        continue
      }

      if (type === 'tool') {
        const step = ensure()
        step.toolEventId = part.id
        step.lastEventId = part.id
        continue
      }

      if (type === 'text' || type === 'reasoning') {
        if (!asString(data.text)) continue
        ensure().lastEventId = part.id
        continue
      }

      if (type === 'patch') {
        const step = ensure()
        step.afterTree = asOptionalString(data.hash) ?? step.afterTree
        step.files = asStringArray(data.files)
        continue
      }

      if (type === 'step-finish') {
        const step = ensure()
        step.afterTree = asOptionalString(data.snapshot) ?? step.afterTree
        finalize()
      }
    }

    finalize()
  }

  return steps
}

function lastVisibleEventId(parts: OpencodeRawPart[]): string | null {
  const visible = sortParts(parts).filter(partIsVisible)
  return visible.length > 0 ? visible[visible.length - 1].id : null
}

function buildV2SnapshotSteps(raw: OpencodeRawSession): OpencodeSnapshotStep[] {
  const partsByMessage = new Map<string, OpencodeRawPart[]>()
  for (const part of raw.parts) {
    const list = partsByMessage.get(part.message_id)
    if (list) list.push(part)
    else partsByMessage.set(part.message_id, [part])
  }

  const messages = [...raw.messages]
    .filter((message) => message.type === 'assistant')
    .sort((a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id))

  const steps: OpencodeSnapshotStep[] = []

  for (const message of messages) {
    const data = messageData(message)
    const snapshot = isRecord(data.snapshot) ? data.snapshot : null
    if (!snapshot) continue

    const beforeTree = asOptionalString(snapshot.start)
    const afterTree = asOptionalString(snapshot.end)
    if (!beforeTree || !afterTree || beforeTree === afterTree) continue

    const eventId = lastVisibleEventId(partsForMessage(raw, message, partsByMessage))
    if (!eventId) continue

    const worktree = directoryAt(raw, message.time_created)
    steps.push({
      eventId,
      beforeTree,
      afterTree,
      files: asStringArray(snapshot.files).map((file) =>
        resolveSessionPath(file, worktree),
      ),
      worktree,
    })
  }

  return steps
}

export function buildOpencodeSnapshotPlan(raw: OpencodeRawSession): OpencodeSnapshotPlan | null {
  const projectId = raw.session.project_id
  const worktree = raw.session.directory
  if (!projectId || !worktree) return null

  const steps = isV2(raw)
    ? buildV2SnapshotSteps(raw)
    : buildV1SnapshotSteps(raw)

  return { projectId, worktree, steps }
}
