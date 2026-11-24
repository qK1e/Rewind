import {
  asNumber,
  asOptionalString,
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type ToolCall,
  type ToolStatus,
} from '../model'
import { normalizePath } from '../engine/virtualFs'
import { mapTool } from './tools'

export interface OpencodeRawMessage {
  id: string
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
}

export interface OpencodeRawSession {
  session: OpencodeRawSessionDetail
  messages: OpencodeRawMessage[]
  parts: OpencodeRawPart[]
}

export interface OpencodeSnapshotStep {
  eventId: string
  beforeTree: string
  afterTree: string
  files: string[]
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

function readToolEvent(part: OpencodeRawPart, directory?: string): SessionEvent | null {
  const data = part.data
  if (!isRecord(data)) return null

  const state = isRecord(data.state) ? data.state : {}
  const toolName = asString(data.tool, 'unknown')
  const time = isRecord(state.time) ? state.time : {}
  const metadata = isRecord(state.metadata) ? state.metadata : {}
  const filediff = isRecord(metadata.filediff) ? metadata.filediff : {}
  const start = asNumber(time.start, part.time_created)
  const end = asNumber(time.end, start)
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

  return {
    kind: 'tool',
    id: part.id,
    ts: start,
    callId: asString(data.callID, part.id),
    tool,
    status,
    output: tool.name === 'read_file' ? undefined : asOptionalString(state.output),
    patch: asOptionalString(filediff.patch),
    isError: status === 'error',
    durationMs: Math.max(0, end - start),
  }
}

export function parseOpencodeSession(raw: OpencodeRawSession): Session {
  const partsByMessage = new Map<string, OpencodeRawPart[]>()
  for (const part of raw.parts) {
    const list = partsByMessage.get(part.message_id)
    if (list) list.push(part)
    else partsByMessage.set(part.message_id, [part])
  }

  const messages = [...raw.messages].sort(
    (a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id),
  )

  const events: SessionEvent[] = []

  for (const message of messages) {
    const data = isRecord(message.data) ? message.data : {}
    const role = asString(data.role)
    const parts = [...(partsByMessage.get(message.id) ?? [])].sort(
      (a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id),
    )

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
        const event = readToolEvent(part, raw.session.directory)
        if (event) events.push(event)
      }
    }
  }

  events.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id))

  const firstUser = events.find((event) => event.kind === 'user_message')
  const fallbackTitle =
    firstUser && firstUser.kind === 'user_message'
      ? firstUser.text.split('\n')[0].slice(0, 80)
      : 'Untitled session'

  return {
    version: SESSION_FORMAT_VERSION,
    id: raw.session.id,
    source: 'opencode',
    title: raw.session.title?.trim() || fallbackTitle,
    directory: raw.session.directory,
    createdAt: raw.session.time_created,
    updatedAt: raw.session.time_updated,
    events,
  }
}

interface SnapshotAccumulator {
  beforeTree: string | null
  afterTree: string | null
  files: string[]
  toolEventId: string | null
  lastEventId: string | null
}

export function buildOpencodeSnapshotPlan(raw: OpencodeRawSession): OpencodeSnapshotPlan | null {
  const projectId = raw.session.project_id
  const worktree = raw.session.directory
  if (!projectId || !worktree) return null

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
    const parts = [...(partsByMessage.get(message.id) ?? [])].sort(
      (a, b) => a.time_created - b.time_created || a.id.localeCompare(b.id),
    )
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

  return { projectId, worktree, steps }
}
