import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { buildOpencodeSnapshotPlan, type OpencodeRawSession } from './adapters/opencode'
import { detectSessionFormat } from './adapters/detect'
import { createClaudeDemoSession } from './demo/claudeDemo'
import { createBigDemoSession } from './demo/bigDemoSession'
import { createBigWriteDemoSession } from './demo/bigWriteDemoSession'
import { createDemoSession, createLegacyDemoSession } from './demo/demoSession'
import {
  asOptionalString,
  isRecord,
  type FileDelta,
  type FsDelta,
  type Session,
  type SessionAgent,
  type SessionMeta,
  type SessionOrigin,
  type SessionReconstruction,
  type SessionSource,
} from './model'
import { codexOriginFromPath } from './pipeline/prepareSession'
import { prepare } from './pipeline/client'
import type { PrepareRequest, TextSource } from './pipeline/protocol'
import { OpencodeLiveSource } from './live/opencodeSource'
import { CodexLiveSource, TextFileLiveSource } from './live/textSource'
import { tauriLiveTransport, type LiveTransport } from './live/transport'
import type { LiveSessionSource, LiveSourceDescriptor } from './live/types'
import { normalizeSessionPath, sessionKey } from '../lib/sessionList'

interface OpencodeSessionSummary {
  id: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
}

/** Бюджет на подготовку дельт opencode: после него сессия открывается без реконструкции. */
export const OPENCODE_DELTA_BUDGET_MS = 5_000

interface SnapshotStepDelta {
  eventId: string
  files: FileDelta[]
}

interface SnapshotDeltaBatch {
  steps: SnapshotStepDelta[]
  unavailable?: string | null
}

export interface CodexSessionSummary {
  id: string
  path: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
  origin?: SessionOrigin
  threadSource?: string
  agent?: SessionAgent
}

export type SessionListItem = SessionMeta

export { codexOriginFromPath }

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || 'session'
}

export async function listOpencodeSessions(): Promise<SessionListItem[]> {
  if (!isTauriRuntime()) return []
  const rows = await invoke<OpencodeSessionSummary[]>('opencode_list_sessions')
  return rows.map((row) => ({
    id: row.id,
    source: 'opencode',
    title: row.title.trim() || 'Untitled session',
    directory: row.directory,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }))
}

export function codexSessionListItems(rows: CodexSessionSummary[]): SessionListItem[] {
  return rows.map((row) => ({
    id: row.path,
    source: 'codex',
    title: row.title.trim() || 'Codex session',
    directory: normalizeSessionPath(row.directory),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    origin: row.origin ?? codexOriginFromPath(row.path),
    threadId: row.id,
    threadSource: row.threadSource,
    agent: row.agent,
  }))
}

export async function listCodexSessions(): Promise<SessionListItem[]> {
  if (!isTauriRuntime()) return []
  const rows = await invoke<CodexSessionSummary[]>('codex_list_sessions')
  return codexSessionListItems(rows)
}

export function sessionOptionKey(session: SessionMeta): string {
  return sessionKey(session)
}

export function sessionKeySource(key: string): SessionSource | null {
  const separator = key.indexOf(':')
  if (separator <= 0) return null
  const source = key.slice(0, separator)
  return source === 'opencode' || source === 'codex' || source === 'claude' || source === 'generic'
    ? source
    : null
}

export function sessionKeyId(key: string): string {
  const separator = key.indexOf(':')
  return separator < 0 ? key : key.slice(separator + 1)
}

async function fetchText(path: string): Promise<string> {
  return invoke<string>('load_text_session', { path })
}

async function loadOpencodeDeltas(raw: OpencodeRawSession): Promise<{
  deltas: FsDelta[]
  reconstruction?: SessionReconstruction
}> {
  const plan = buildOpencodeSnapshotPlan(raw)
  if (!plan || plan.steps.length === 0) return { deltas: [] }

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), OPENCODE_DELTA_BUDGET_MS)
  })

  try {
    const response = await Promise.race([
      invoke<SnapshotDeltaBatch>('opencode_snapshot_deltas', {
        projectId: plan.projectId,
        worktree: plan.worktree,
        steps: plan.steps.map((step) => ({
          eventId: step.eventId,
          worktree: step.worktree ?? plan.worktree,
          beforeTree: step.beforeTree,
          afterTree: step.afterTree,
        })),
      }),
      timeout,
    ])

    if (response === 'timeout') {
      return {
        deltas: [],
        reconstruction: {
          status: 'unavailable',
          reason: `подготовка изменений заняла больше ${OPENCODE_DELTA_BUDGET_MS} мс`,
        },
      }
    }

    const deltas: FsDelta[] = []
    for (const step of response.steps) {
      const usable = step.files.filter((file) => !file.binary || file.kind === 'delete')
      if (usable.length > 0) deltas.push({ eventId: step.eventId, files: usable })
    }

    return {
      deltas,
      reconstruction: response.unavailable
        ? { status: 'unavailable', reason: response.unavailable }
        : undefined,
    }
  } catch (cause) {
    return {
      deltas: [],
      reconstruction: {
        status: 'unavailable',
        reason: cause instanceof Error ? cause.message : String(cause),
      },
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Получает данные opencode через `invoke` и передаёт их в pipeline. */
export async function createOpencodeSessionRequest(id: string): Promise<PrepareRequest> {
  const raw = await invoke<OpencodeRawSession>('opencode_load_session', { sessionId: id })
  const { deltas, reconstruction } = await loadOpencodeDeltas(raw)
  return { kind: 'opencode', raw, deltas, reconstruction }
}

export async function loadOpencodeSession(id: string): Promise<Session> {
  return (await prepare(await createOpencodeSessionRequest(id))).session
}

/**
 * Быстро достаёт id корневого thread из первой записи `session_meta`, чтобы
 * найти rollout-файлы субагентов без полного разбора лога. Строки читаются
 * лениво: сначала находится первая запись, поэтому большой лог не копируется
 * целиком в массив строк в потоке интерфейса.
 */
function codexThreadId(text: string): string | undefined {
  let offset = 0
  while (offset < text.length) {
    let end = text.indexOf('\n', offset)
    if (end < 0) end = text.length
    const trimmed = text.slice(offset, end).trim()
    offset = end + 1
    if (!trimmed) continue
    let record: unknown
    try {
      record = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!isRecord(record) || record.type !== 'session_meta') continue
    const payload = isRecord(record.payload) ? record.payload : {}
    return asOptionalString(payload.id) ?? asOptionalString(payload.session_id)
  }
  return undefined
}

export function collectDescendants(
  parentThreadId: string,
  sessions: SessionListItem[],
): SessionListItem[] {
  const result: SessionListItem[] = []
  const seen = new Set<string>()

  const visit = (threadId: string) => {
    for (const session of sessions) {
      if (seen.has(session.id)) continue
      if (session.agent?.parentThreadId !== threadId) continue
      seen.add(session.id)
      result.push(session)
      const childThreadId = session.agent.threadId ?? session.threadId
      if (childThreadId) visit(childThreadId)
    }
  }

  visit(parentThreadId)
  return result
}

/** Собирает запрос Codex из уже прочитанного rollout-файла. */
async function buildCodexRequest(
  path: string,
  text: string,
  sessions?: SessionListItem[],
): Promise<PrepareRequest> {
  const request: PrepareRequest = { kind: 'text', source: 'codex', fileName: path, text }
  if (!sessions) return request

  const threadId = codexThreadId(text)
  if (!threadId) return request

  const descendants = collectDescendants(threadId, sessions)
  if (descendants.length === 0) return request

  const children = await Promise.all(
    descendants.map(async (descendant) => {
      try {
        return { fileName: descendant.id, text: await fetchText(descendant.id) }
      } catch {
        return null
      }
    }),
  )

  return {
    ...request,
    children: children.filter(
      (child): child is { fileName: string; text: string } => child !== null,
    ),
  }
}

/** Загружает тексты rollout-файлов Codex и передаёт разбор в pipeline. */
export async function createCodexSessionRequest(
  path: string,
  sessions?: SessionListItem[],
): Promise<PrepareRequest> {
  return buildCodexRequest(path, await fetchText(path), sessions)
}

/**
 * Собирает запрос из уже прочитанного текста и сам определяет формат.
 * Используется перетаскиванием, где файл приходит как DOM `File` без пути.
 */
export async function createTextSessionRequest(
  fileName: string,
  text: string,
  sessions?: SessionListItem[],
): Promise<PrepareRequest> {
  const source = detectSessionFormat(fileName, text)
  if (source === 'codex') return buildCodexRequest(fileName, text, sessions)
  return { kind: 'text', source, fileName, text }
}

/** Читает текст файла сессии через Rust-команду `load_text_session`. */
export async function readSessionText(path: string): Promise<string> {
  return fetchText(path)
}

export async function createSessionRequest(
  path: string,
  source: SessionSource = 'generic',
  sessions?: SessionListItem[],
): Promise<PrepareRequest> {
  if (source === 'codex') return createCodexSessionRequest(path, sessions)
  const textSource: TextSource = source === 'opencode' ? 'generic' : source
  return {
    kind: 'text',
    source: textSource,
    fileName: path,
    text: await fetchText(path),
  }
}

export async function loadSessionFromPath(
  path: string,
  source: SessionSource = 'generic',
  sessions?: SessionListItem[],
): Promise<Session> {
  return (await prepare(await createSessionRequest(path, source, sessions))).session
}

export async function loadClaudeSession(path: string): Promise<Session> {
  return (await prepare(await createSessionRequest(path, 'claude'))).session
}

export async function loadCodexSession(
  path: string,
  sessions?: SessionListItem[],
): Promise<Session> {
  return (await prepare(await createCodexSessionRequest(path, sessions))).session
}

export async function pickSessionFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null
  const selected = await open({
    multiple: false,
    filters: [{ name: 'Session log', extensions: ['json', 'jsonl', 'ndjson'] }],
  })
  return typeof selected === 'string' ? selected : null
}

export function detectSource(path: string): SessionSource {
  const lower = path.toLowerCase()
  if (baseName(lower).startsWith('rollout-')) return 'codex'
  return lower.endsWith('.jsonl') || lower.endsWith('.ndjson') ? 'claude' : 'generic'
}

export function loadDemoSession(): Session {
  return createDemoSession()
}

export function loadClaudeDemoSession(): Session {
  return createClaudeDemoSession()
}

export function loadLegacyDemoSession(): Session {
  return createLegacyDemoSession()
}

export function createDemoRequest(): PrepareRequest {
  return { kind: 'session', session: createDemoSession() }
}

export function createClaudeDemoRequest(): PrepareRequest {
  return { kind: 'session', session: createClaudeDemoSession() }
}

export function createLegacyDemoRequest(): PrepareRequest {
  return { kind: 'session', session: createLegacyDemoSession() }
}

export function createBigDemoRequest(): PrepareRequest {
  return { kind: 'session', session: createBigDemoSession() }
}

export function createBigWriteDemoRequest(): PrepareRequest {
  return { kind: 'session', session: createBigWriteDemoSession() }
}

export { parseGenericSession, parseSessionText } from './adapters/generic'

/**
 * Выбирает live-источник по открытой сессии. `null` означает, что источник
 * не поддерживает инкрементальное чтение (generic JSON).
 */
export function createLiveSource(
  descriptor: LiveSourceDescriptor | null,
  sessions: SessionListItem[] = [],
  transport: LiveTransport = tauriLiveTransport,
): LiveSessionSource | null {
  if (!descriptor) return null
  if (descriptor.source === 'opencode') {
    return new OpencodeLiveSource(descriptor.id, transport)
  }
  if (descriptor.source === 'claude') {
    return new TextFileLiveSource(descriptor.id, transport)
  }
  const descendants = descriptor.threadId
    ? collectDescendants(descriptor.threadId, sessions)
    : []
  return new CodexLiveSource(
    descriptor.id,
    descendants.map((session) => session.id),
    transport,
  )
}
