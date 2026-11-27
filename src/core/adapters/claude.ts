import {
  asNumber,
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type ToolCall,
  type ToolEvent,
} from '../model'
import { resolveSessionPath } from './opencode'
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

function resolveClaudeTool(tool: ToolCall, directory?: string): ToolCall {
  switch (tool.name) {
    case 'write_file':
    case 'edit_file':
    case 'multi_edit':
    case 'read_file':
    case 'list_files':
    case 'notebook_edit':
      return { ...tool, path: resolveSessionPath(tool.path, directory) }
    case 'search':
      return tool.path ? { ...tool, path: resolveSessionPath(tool.path, directory) } : tool
    default:
      return tool
  }
}

export function parseClaudeRecords(text: string): unknown[] {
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
  return records
}

export function collectClaudeToolResults(records: unknown[]): Map<string, Record<string, unknown>> {
  const results = new Map<string, Record<string, unknown>>()
  for (const record of records) {
    if (!isRecord(record) || !isRecord(record.toolUseResult)) continue
    const message = isRecord(record.message) ? record.message : null
    const content = message?.content
    if (!Array.isArray(content)) continue

    const blocks = content.filter(
      (block): block is Record<string, unknown> => isRecord(block) && block.type === 'tool_result',
    )
    if (blocks.length !== 1 || blocks[0].is_error === true) continue

    const callId = asString(blocks[0].tool_use_id)
    if (callId) results.set(callId, record.toolUseResult)
  }
  return results
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    if (typeof record[key] === 'string') return record[key]
  }
  return undefined
}

function fullReadContent(result: Record<string, unknown> | undefined): string | undefined {
  if (!result || !isRecord(result.file)) return undefined
  const file = result.file
  if (file.truncatedByTokenCap === true) return undefined
  if (typeof file.content !== 'string') return undefined

  const start = asNumber(file.startLine, 1)
  const lines = asNumber(file.numLines, -1)
  const total = asNumber(file.totalLines, -1)
  if (lines < 0 || total < 0 || start > 1) return undefined
  if (start + lines - 1 < total) return undefined
  return file.content
}

export function parseClaudeTranscript(text: string, fallbackId = 'claude-session'): Session {
  return buildClaudeSession(parseClaudeRecords(text), fallbackId)
}

export function buildClaudeSession(records: unknown[], fallbackId = 'claude-session'): Session {
  const events: SessionEvent[] = []
  const pendingTools = new Map<string, ToolEvent>()
  const toolResults = collectClaudeToolResults(records)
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
          tool: resolveClaudeTool(mapTool(asString(block.name, 'unknown'), block.input), directory),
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

  for (const event of events) {
    if (event.kind !== 'tool' || event.tool.name !== 'read_file') continue
    if (event.status !== 'completed') continue
    const content = fullReadContent(toolResults.get(event.callId))
    if (content !== undefined) event.tool = { ...event.tool, content }
  }

  for (const event of events) {
    if (event.kind !== 'tool' || event.tool.name !== 'notebook_edit') continue
    if (event.status !== 'completed') continue
    const result = toolResults.get(event.callId)
    if (!result) continue
    const oldSource = event.tool.oldSource ?? stringField(result, 'old_source', 'oldSource')
    const newSource = event.tool.newSource ?? stringField(result, 'new_source', 'newSource')
    if (oldSource === event.tool.oldSource && newSource === event.tool.newSource) continue
    event.tool = { ...event.tool, oldSource, newSource }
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
