import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { buildClaudeSession, parseClaudeRecords } from './adapters/claude'
import { buildClaudeDeltas } from './adapters/claudeDeltas'
import { buildCodexSession, parseCodexRecords } from './adapters/codex'
import { buildCodexDeltas } from './adapters/codexPatches'
import { mergeCodexSessions } from './adapters/codexSubagents'
import { parseGenericSession, parseSessionText } from './adapters/generic'
import {
  buildOpencodeSnapshotPlan,
  parseOpencodeSession,
  type OpencodeRawSession,
} from './adapters/opencode'
import { createDemoSession, createLegacyDemoSession } from './demo/demoSession'
import { createClaudeDemoSession } from './demo/claudeDemo'
import type {
  FileDelta,
  FsDelta,
  Session,
  SessionAgent,
  SessionMeta,
  SessionOrigin,
  SessionSource,
} from './model'

interface OpencodeSessionSummary {
  id: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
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

const WSL_PREFIXES = ['\\\\wsl.localhost\\', '\\\\wsl$\\'] as const

export function codexOriginFromPath(path: string): SessionOrigin | undefined {
  if (!path) return undefined
  const normalized = path.replace(/\//g, '\\')
  const lower = normalized.toLowerCase()
  for (const prefix of WSL_PREFIXES) {
    if (!lower.startsWith(prefix)) continue
    const distro = normalized.slice(prefix.length).split('\\')[0]
    return distro ? { platform: 'wsl', distro } : { platform: 'wsl' }
  }
  return { platform: 'windows' }
}

export type SessionListItem = SessionMeta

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
    directory: row.directory,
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
  return `${session.source}:${session.id}`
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

async function loadOpencodeDeltas(raw: OpencodeRawSession): Promise<FsDelta[]> {
  const plan = buildOpencodeSnapshotPlan(raw)
  if (!plan) return []

  const deltas: FsDelta[] = []
  for (const step of plan.steps) {
    try {
      const files = await invoke<FileDelta[]>('opencode_snapshot_delta', {
        projectId: plan.projectId,
        worktree: plan.worktree,
        beforeTree: step.beforeTree,
        afterTree: step.afterTree,
      })
      const usable = files.filter((file) => !file.binary || file.kind === 'delete')
      if (usable.length > 0) deltas.push({ eventId: step.eventId, files: usable })
    } catch {
      continue
    }
  }
  return deltas
}

export async function loadOpencodeSession(id: string): Promise<Session> {
  const raw = await invoke<OpencodeRawSession>('opencode_load_session', { sessionId: id })
  const session = parseOpencodeSession(raw)
  const deltas = await loadOpencodeDeltas(raw)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}

export async function loadSessionFromPath(
  path: string,
  source: SessionSource = 'generic',
  sessions?: SessionListItem[],
): Promise<Session> {
  if (source === 'codex') return loadCodexSession(path, sessions)
  if (source === 'claude') return loadClaudeSession(path)
  const text = await invoke<string>('load_text_session', { path })
  return parseSessionText(text, baseName(path))
}

export async function loadClaudeSession(path: string): Promise<Session> {
  const text = await invoke<string>('load_text_session', { path })
  const records = parseClaudeRecords(text)
  const session = buildClaudeSession(records, baseName(path))
  const deltas = buildClaudeDeltas(session, records)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}

async function loadCodexFile(path: string): Promise<Session> {
  const text = await invoke<string>('load_text_session', { path })
  const records = parseCodexRecords(text)
  const session = buildCodexSession(records, baseName(path))
  const origin = codexOriginFromPath(path)
  if (origin) session.origin = origin
  const deltas = buildCodexDeltas(session, records)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}

function collectDescendants(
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

export async function loadCodexSession(
  path: string,
  sessions?: SessionListItem[],
): Promise<Session> {
  const root = await loadCodexFile(path)
  if (!sessions || !root.threadId) return mergeCodexSessions(root, [])

  const descendants = collectDescendants(root.threadId, sessions)
  if (descendants.length === 0) return mergeCodexSessions(root, [])

  const children = await Promise.all(
    descendants.map(async (descendant) => {
      try {
        return await loadCodexFile(descendant.id)
      } catch {
        return null
      }
    }),
  )
  return mergeCodexSessions(
    root,
    children.filter((child): child is Session => child !== null),
  )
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

export { parseGenericSession, parseSessionText }
