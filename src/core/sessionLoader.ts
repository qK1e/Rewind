import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { parseClaudeTranscript } from './adapters/claude'
import { parseGenericSession, parseSessionText } from './adapters/generic'
import {
  buildOpencodeSnapshotPlan,
  parseOpencodeSession,
  type OpencodeRawSession,
} from './adapters/opencode'
import { createDemoSession, createLegacyDemoSession } from './demo/demoSession'
import type { FileDelta, FsDelta, Session, SessionMeta, SessionSource } from './model'

interface OpencodeSessionSummary {
  id: string
  title: string
  directory: string
  createdAt: number
  updatedAt: number
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || 'session'
}

export async function listOpencodeSessions(): Promise<SessionMeta[]> {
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
): Promise<Session> {
  const text = await invoke<string>('load_text_session', { path })
  if (source === 'claude') return parseClaudeTranscript(text, baseName(path))
  return parseSessionText(text, baseName(path))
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
  return lower.endsWith('.jsonl') || lower.endsWith('.ndjson') ? 'claude' : 'generic'
}

export function loadDemoSession(): Session {
  return createDemoSession()
}

export function loadLegacyDemoSession(): Session {
  return createLegacyDemoSession()
}

export { parseGenericSession, parseSessionText }
