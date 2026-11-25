import {
  asOptionalString,
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type ToolCall,
  type ToolEvent,
} from '../model'
import { mapTool } from './tools'
import { resolveSessionPath } from './opencode'
import { normalizePath } from '../engine/virtualFs'

const SERVICE_PREFIXES = [
  '<permissions instructions',
  '# AGENTS.md instructions',
  '<environment_context',
  '<user_instructions',
]

export interface CodexPatchChange {
  path: string
  diff: string
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return fallback
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value
    .map((block) => {
      if (typeof block === 'string') return block
      if (!isRecord(block)) return ''
      const type = asString(block.type)
      if (type === 'input_text' || type === 'output_text' || type === 'text' || type === 'summary_text') {
        return asString(block.text)
      }
      return ''
    })
    .filter((text) => text.trim().length > 0)
    .join('\n')
}

function isServiceMessage(text: string): boolean {
  const trimmed = text.trimStart()
  return SERVICE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
}

function parseArguments(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value
  if (typeof value !== 'string') return {}
  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function mapCodexTool(
  name: string,
  payload: Record<string, unknown>,
  directory?: string,
): ToolCall {
  const tool = name.toLowerCase()

  if (tool === 'shell_command' || tool === 'exec_command' || tool === 'local_shell') {
    const args = parseArguments(payload.arguments)
    return {
      name: 'bash',
      command: asString(args.command),
      workdir: asOptionalString(args.workdir ?? args.cwd) ?? directory,
    }
  }

  if (tool === 'apply_patch') {
    const raw = payload.input ?? payload.patch ?? payload.arguments
    return { name: 'other', rawTool: 'apply_patch', raw }
  }

  const args = parseArguments(payload.arguments)
  const mapped = mapTool(name, args)
  if (
    mapped.name === 'write_file' ||
    mapped.name === 'edit_file' ||
    mapped.name === 'read_file' ||
    mapped.name === 'list_files'
  ) {
    return { ...mapped, path: resolveSessionPath(mapped.path, directory) }
  }
  return mapped
}

function shellOutputFailed(output: string): boolean {
  const match = /^Exit code: (-?\d+)/m.exec(output)
  return match !== null && Number(match[1]) !== 0
}

function patchOutputFailed(output: string): boolean {
  return /(verification failed|failed to (?:find|apply)|apply_patch verification failed)/i.test(
    output,
  )
}

function isPatchSuccess(value: unknown): boolean {
  return value !== false
}

export function patchChanges(payload: Record<string, unknown>): CodexPatchChange[] {
  const changes = isRecord(payload.changes) ? payload.changes : {}
  const result: CodexPatchChange[] = []
  for (const [path, change] of Object.entries(changes)) {
    if (!isRecord(change)) continue
    const diff = asString(change.unified_diff)
    if (!diff) continue
    result.push({ path, diff })
  }
  return result
}

export function parseCodexRecords(text: string): unknown[] {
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

export function parseCodexTranscript(text: string, fallbackId = 'codex-session'): Session {
  return buildCodexSession(parseCodexRecords(text), fallbackId)
}

export function buildCodexSession(records: unknown[], fallbackId = 'codex-session'): Session {
  const events: SessionEvent[] = []
  const pending = new Map<string, ToolEvent>()
  let sessionId = fallbackId
  let directory: string | undefined
  let createdAt: number | undefined
  let lastTs = 0

  records.forEach((record, index) => {
    if (!isRecord(record)) return

    const ts = parseTimestamp(record.timestamp, lastTs + 1)
    lastTs = ts
    const recordId = `codex-${index}`
    const payload = isRecord(record.payload) ? record.payload : {}
    const type = asString(record.type)
    const payloadType = asString(payload.type)

    if (type === 'session_meta') {
      const id = asOptionalString(payload.id) ?? asOptionalString(payload.session_id)
      if (id) sessionId = id
      const cwd = asOptionalString(payload.cwd)
      if (cwd) directory = cwd
      createdAt ??= parseTimestamp(payload.timestamp, ts)
      return
    }

    if (type !== 'response_item') return

    if (payloadType === 'message') {
      const role = asString(payload.role)
      if (role !== 'user' && role !== 'assistant') return
      const text = contentText(payload.content)
      if (!text.trim()) return
      if (role === 'user' && isServiceMessage(text)) return
      events.push({
        kind: role === 'user' ? 'user_message' : 'assistant_message',
        id: `${recordId}:message`,
        ts,
        text,
      })
      return
    }

    if (payloadType === 'reasoning') {
      const text =
        contentText(payload.summary) ||
        (Array.isArray(payload.content) ? contentText(payload.content) : '')
      if (!text.trim()) return
      events.push({ kind: 'reasoning', id: `${recordId}:reasoning`, ts, text })
      return
    }

    if (payloadType === 'function_call' || payloadType === 'custom_tool_call') {
      const name = asString(payload.name, 'unknown')
      const callId = asOptionalString(payload.call_id) ?? asString(payload.id, `${recordId}:call`)
      const event: ToolEvent = {
        kind: 'tool',
        id: `${recordId}:tool`,
        ts,
        callId,
        tool: mapCodexTool(name, payload, directory),
        status: 'pending',
      }
      pending.set(callId, event)
      events.push(event)
      return
    }

    if (payloadType === 'function_call_output' || payloadType === 'custom_tool_call_output') {
      const callId = asString(payload.call_id)
      const target = pending.get(callId)
      if (!target) return
      const output = typeof payload.output === 'string' ? payload.output : contentText(payload.output)
      target.output = output
      target.isError =
        target.tool.name === 'bash' ? shellOutputFailed(output) : patchOutputFailed(output)
      target.status = target.isError ? 'error' : 'completed'
      return
    }
  })

  const patchResults = collectPatchResults(records)
  for (const [callId, result] of patchResults) {
    const target = pending.get(callId)
    if (!target) continue
    target.patch = result.diff
    target.patchChanges = result.changes
    target.isError = !result.success
    target.status = result.success ? 'completed' : 'error'
    if (!target.output && result.output) target.output = result.output
  }

  events.sort((a, b) => a.ts - b.ts)

  const firstUser = events.find((event) => event.kind === 'user_message')
  const title =
    firstUser && firstUser.kind === 'user_message'
      ? firstUser.text.split('\n')[0].slice(0, 80).trim() || 'Codex session'
      : 'Codex session'

  return {
    version: SESSION_FORMAT_VERSION,
    id: sessionId,
    source: 'codex',
    title,
    directory,
    createdAt: createdAt ?? events[0]?.ts,
    updatedAt: events.at(-1)?.ts,
    events,
  }
}

export interface CodexPatchResult {
  success: boolean
  diff: string
  changes: CodexPatchChange[]
  output?: string
}

export function collectPatchResults(records: unknown[]): Map<string, CodexPatchResult> {
  const results = new Map<string, CodexPatchResult>()
  for (const record of records) {
    if (!isRecord(record) || asString(record.type) !== 'event_msg') continue
    const payload = isRecord(record.payload) ? record.payload : {}
    if (asString(payload.type) !== 'patch_apply_end') continue
    const callId = asOptionalString(payload.call_id)
    if (!callId) continue
    const changes = patchChanges(payload)
    results.set(callId, {
      success: isPatchSuccess(payload.success),
      diff: changes.map((change) => change.diff).join('\n'),
      changes: changes.map((change) => ({ path: normalizePath(change.path), diff: change.diff })),
      output: asOptionalString(payload.stdout),
    })
  }
  return results
}
