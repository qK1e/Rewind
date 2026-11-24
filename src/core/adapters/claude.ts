import {
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type ToolEvent,
} from '../model'
import { mapTool } from './tools'

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return fallback
}

function contentToText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value
    .map((block) => {
      if (typeof block === 'string') return block
      if (isRecord(block) && typeof block.text === 'string') return block.text
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

export function parseClaudeTranscript(text: string, fallbackId = 'claude-session'): Session {
  const records: unknown[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      records.push(JSON.parse(trimmed))
    } catch {
      continue
    }
  }
  return buildClaudeSession(records, fallbackId)
}

export function buildClaudeSession(records: unknown[], fallbackId = 'claude-session'): Session {
  const events: SessionEvent[] = []
  const pendingTools = new Map<string, ToolEvent>()
  let sessionId = fallbackId
  let directory: string | undefined
  let lastTs = 0
  let counter = 0

  for (const record of records) {
    if (!isRecord(record)) continue
    counter += 1

    if (typeof record.sessionId === 'string') sessionId = record.sessionId
    if (typeof record.cwd === 'string') directory = record.cwd

    const ts = parseTimestamp(record.timestamp, lastTs + 1)
    lastTs = ts
    const recordId = asString(record.uuid, `claude-${counter}`)
    const message = isRecord(record.message) ? record.message : record
    const role = asString(message.role, asString(record.type))
    const content = message.content

    if (typeof content === 'string') {
      if (!content.trim()) continue
      events.push({
        kind: role === 'assistant' ? 'assistant_message' : 'user_message',
        id: recordId,
        ts,
        text: content,
      })
      continue
    }

    if (!Array.isArray(content)) continue

    content.forEach((block, index) => {
      if (!isRecord(block)) return
      const type = asString(block.type)
      const blockId = `${recordId}:${index}`

      if (type === 'text') {
        const value = asString(block.text)
        if (!value.trim()) return
        events.push({
          kind: role === 'assistant' ? 'assistant_message' : 'user_message',
          id: blockId,
          ts,
          text: value,
        })
        return
      }

      if (type === 'thinking' || type === 'reasoning') {
        const value = asString(block.thinking, asString(block.text))
        if (!value.trim()) return
        events.push({ kind: 'reasoning', id: blockId, ts, text: value })
        return
      }

      if (type === 'tool_use') {
        const callId = asString(block.id, blockId)
        const event: ToolEvent = {
          kind: 'tool',
          id: blockId,
          ts,
          callId,
          tool: mapTool(asString(block.name, 'unknown'), block.input),
          status: 'pending',
        }
        pendingTools.set(callId, event)
        events.push(event)
        return
      }

      if (type === 'tool_result') {
        const callId = asString(block.tool_use_id)
        const target = pendingTools.get(callId)
        if (!target) return
        target.output = contentToText(block.content)
        target.isError = block.is_error === true
        target.status = target.isError ? 'error' : 'completed'
      }
    })
  }

  const firstUser = events.find((event) => event.kind === 'user_message')
  const fallbackTitle =
    firstUser && firstUser.kind === 'user_message'
      ? firstUser.text.split('\n')[0].slice(0, 80)
      : 'Claude Code session'

  const updatedAt = events.length > 0 ? events[events.length - 1].ts : undefined

  return {
    version: SESSION_FORMAT_VERSION,
    id: sessionId,
    source: 'claude',
    title: fallbackTitle,
    directory,
    createdAt: events[0]?.ts,
    updatedAt,
    events,
  }
}
