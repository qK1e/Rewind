import {
  asNumber,
  asOptionalString,
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type ToolStatus,
} from '../model'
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

function toolStatus(value: unknown): ToolStatus {
  if (value === 'error' || value === 'failed') return 'error'
  if (value === 'completed' || value === 'success') return 'completed'
  return 'pending'
}

function readToolEvent(part: OpencodeRawPart): SessionEvent | null {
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

  let tool = mapTool(toolName, state.input)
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
        const event = readToolEvent(part)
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
