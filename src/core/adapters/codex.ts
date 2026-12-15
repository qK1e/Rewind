import {
  asOptionalString,
  asString,
  collectSessionModels,
  isRecord,
  SESSION_FORMAT_VERSION,
  usageHasValues,
  type Session,
  type SessionAgent,
  type SessionEvent,
  type SessionModelEntry,
  type SessionUsage,
  type ToolCall,
  type ToolEvent,
  type ToolPatch,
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
  content?: string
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
    const content = typeof change.content === 'string' ? change.content : undefined
    if (!diff && content === undefined) continue
    result.push({ path, diff, content })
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

function commandText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  const parts = value.filter((part): part is string => typeof part === 'string')
  if (parts.length >= 3 && /(?:^|[\\/])(?:ba|z|da)?sh(?:\.exe)?$/i.test(parts[0])) {
    const flag = parts[1]
    if (flag === '-lc' || flag === '-c' || flag === '/c' || flag === '-Command') {
      return parts.slice(2).join(' ')
    }
  }
  return parts.join(' ')
}

function fileUriPath(value: string): string | undefined {
  if (!value) return undefined
  const withoutScheme = value.startsWith('file://') ? value.slice('file://'.length) : value
  return /^\/[A-Za-z]:\//.test(withoutScheme) ? withoutScheme.slice(1) : withoutScheme
}

function durationMs(value: unknown): number | undefined {
  if (!isRecord(value)) return undefined
  const secs = typeof value.secs === 'number' ? value.secs : 0
  const nanos = typeof value.nanos === 'number' ? value.nanos : 0
  return Math.round(secs * 1000 + nanos / 1_000_000)
}

/** Итог расхода Codex из `event_msg.token_count` → `info.total_token_usage`. */
function codexTokenUsage(payload: Record<string, unknown>): SessionUsage | undefined {
  const info = isRecord(payload.info) ? payload.info : undefined
  const total = info && isRecord(info.total_token_usage) ? info.total_token_usage : undefined
  if (!total) return undefined
  const usage: SessionUsage = {}
  const put = (key: keyof SessionUsage, value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) usage[key] = value
  }
  put('inputTokens', total.input_tokens)
  put('cacheReadTokens', total.cached_input_tokens)
  put('cacheWriteTokens', total.cache_write_input_tokens)
  put('outputTokens', total.output_tokens)
  put('reasoningTokens', total.reasoning_output_tokens)
  return usageHasValues(usage) ? usage : undefined
}

function patchKind(value: string): ToolPatch['kind'] {
  if (value === 'add') return 'create'
  if (value === 'delete') return 'delete'
  return 'modify'
}

function agentFromSource(value: unknown, threadId: string): SessionAgent | undefined {
  if (!isRecord(value) || !isRecord(value.subagent)) return undefined
  const spawn = isRecord(value.subagent.thread_spawn) ? value.subagent.thread_spawn : null
  if (!spawn) return undefined
  return {
    threadId,
    parentThreadId: asOptionalString(spawn.parent_thread_id),
    depth: typeof spawn.depth === 'number' ? spawn.depth : undefined,
    path: asOptionalString(spawn.agent_path),
    nickname: asOptionalString(spawn.agent_nickname),
    role: asOptionalString(spawn.agent_role),
  }
}

function collectAgentStatuses(records: unknown[]): Map<string, string> {
  const statuses = new Map<string, string>()
  for (const record of records) {
    if (!isRecord(record) || asString(record.type) !== 'response_item') continue
    const payload = isRecord(record.payload) ? record.payload : {}
    if (asString(payload.type) !== 'function_call_output') continue
    const parsed =
      typeof payload.output === 'string' ? parseArguments(payload.output) : payload.output
    if (!isRecord(parsed) || !Array.isArray(parsed.agents)) continue
    for (const agent of parsed.agents) {
      if (!isRecord(agent)) continue
      const name = asOptionalString(agent.agent_name)
      const status = agent.agent_status
      if (!name || !isRecord(status)) continue
      const completed = asOptionalString(status.completed)
      if (completed) statuses.set(name, completed)
    }
  }
  return statuses
}

export function buildCodexSession(records: unknown[], fallbackId = 'codex-session'): Session {
  const events: SessionEvent[] = []
  const pending = new Map<string, ToolEvent>()
  const seenCallIds = new Set<string>()
  const agentStatuses = collectAgentStatuses(records)
  let sessionId = fallbackId
  let threadId: string | undefined
  let threadSource: string | undefined
  let agent: SessionAgent | undefined
  let directory: string | undefined
  let createdAt: number | undefined
  let metaSeen = false
  let lastTs = 0
  let modelProvider: string | undefined
  const modelEntries: SessionModelEntry[] = []
  let usage: SessionUsage | undefined
  let sessionDurationMs = 0

  records.forEach((record, index) => {
    if (!isRecord(record)) return

    const ts = parseTimestamp(record.timestamp, lastTs + 1)
    lastTs = ts
    const recordId = `codex-${index}`
    const payload = isRecord(record.payload) ? record.payload : {}
    const type = asString(record.type)
    const payloadType = asString(payload.type)

    if (type === 'session_meta') {
      // Subagent rollouts can embed a second session_meta for the parent thread
      // (forked context). Only the first record describes this rollout.
      if (metaSeen) return
      metaSeen = true
      const id = asOptionalString(payload.id) ?? asOptionalString(payload.session_id)
      if (id) {
        sessionId = id
        threadId = id
      }
      const cwd = asOptionalString(payload.cwd)
      if (cwd) directory = cwd
      threadSource = asOptionalString(payload.thread_source)
      modelProvider = asOptionalString(payload.model_provider) ?? modelProvider
      agent = agentFromSource(payload.source, threadId ?? sessionId) ?? agent
      createdAt ??= parseTimestamp(payload.timestamp, ts)
      return
    }

    if (type === 'turn_context') {
      // Модель хода: Codex пишет её в `turn_context.model`, а провайдера — один
      // раз на rollout в `session_meta.model_provider`.
      const id = asOptionalString(payload.model)
      if (id) {
        modelEntries.push({
          ts,
          model: modelProvider ? { id, provider: modelProvider } : { id },
        })
      }
      return
    }

    if (type === 'event_msg' && payloadType === 'token_count') {
      // Запись есть не во всех сессиях; итог — кумулятивный `total_token_usage`
      // последней такой записи. Отсутствие записи не синтезируется.
      const next = codexTokenUsage(payload)
      if (next) usage = next
      return
    }

    if (type === 'event_msg' && payloadType === 'task_complete') {
      const ms = typeof payload.duration_ms === 'number' ? payload.duration_ms : 0
      if (Number.isFinite(ms) && ms > 0) sessionDurationMs += ms
      return
    }

    if (type === 'event_msg' && payloadType === 'item_completed') {
      const item = isRecord(payload.item) ? payload.item : {}
      const itemType = asString(item.type)

      if (itemType === 'CommandExecution') {
        const callId = asString(item.id, `${recordId}:command`)
        const command = commandText(item.command)
        if (!command) return
        const exitCode = typeof item.exit_code === 'number' ? item.exit_code : undefined
        const isError = asString(item.status, 'completed') !== 'completed' ||
          (exitCode !== undefined && exitCode !== 0)
        const event: ToolEvent = {
          kind: 'tool',
          id: `${recordId}:command`,
          ts,
          callId,
          tool: {
            name: 'bash',
            command,
            workdir: fileUriPath(asString(item.cwd)) ?? directory,
          },
          status: isError ? 'error' : 'completed',
          output: asString(item.aggregated_output),
          isError,
          durationMs: durationMs(item.duration),
        }
        seenCallIds.add(callId)
        pending.set(callId, event)
        events.push(event)
        return
      }

      if (itemType === 'FileChange') {
        const changes = isRecord(item.changes) ? item.changes : {}
        const patchChanges: ToolPatch[] = []
        for (const [path, change] of Object.entries(changes)) {
          if (!isRecord(change)) continue
          const diff = asString(change.unified_diff)
          const content = typeof change.content === 'string' ? change.content : undefined
          patchChanges.push({
            path: normalizePath(path),
            diff,
            kind: patchKind(asString(change.type)),
            movePath: asOptionalString(change.move_path),
            content,
          })
        }
        if (patchChanges.length === 0) return
        const callId = asString(item.id, `${recordId}:file-change`)
        const patch = patchChanges.map((change) => change.diff).filter(Boolean).join('\n')
        const status = asString(item.status, 'completed')
        const output = [asString(item.stdout), asString(item.stderr)].filter(Boolean).join('\n')
        const event: ToolEvent = {
          kind: 'tool',
          id: `${recordId}:file-change`,
          ts,
          callId,
          tool: { name: 'other', rawTool: 'apply_patch', raw: patch },
          status: status === 'completed' ? 'completed' : 'error',
          output,
          patch,
          patchChanges,
          isError: status !== 'completed',
          durationMs: durationMs(item.duration),
        }
        seenCallIds.add(callId)
        pending.set(callId, event)
        events.push(event)
        return
      }

      if (itemType === 'SubAgentActivity') {
        const agentThreadId = asString(item.agent_thread_id)
        const agentPath = asOptionalString(item.agent_path)
        const activityKind = asString(item.kind, 'interacted')
        const agentRef = agentThreadId
          ? { threadId: agentThreadId, path: agentPath }
          : undefined
        const callId = asString(item.id, `${recordId}:subagent-${activityKind}`)

        if (activityKind === 'completed') {
          const event: ToolEvent = {
            kind: 'tool',
            id: `${recordId}:subagent-completed`,
            ts,
            callId,
            tool: {
              name: 'other',
              rawTool: 'subagent_completed',
              raw: { agentPath, agentThreadId },
            },
            status: 'completed',
            output: (agentPath && agentStatuses.get(agentPath)) || '',
            agent: agentRef,
          }
          events.push(event)
          return
        }

        if (seenCallIds.has(callId)) return
        const event: ToolEvent = {
          kind: 'tool',
          id: `${recordId}:subagent-${activityKind}`,
          ts,
          callId,
          tool: {
            name: 'other',
            rawTool: `subagent_${activityKind}`,
            raw: { agentPath, agentThreadId },
          },
          status: 'completed',
          output: agentPath ? `${agentPath}` : '',
          agent: agentRef,
        }
        seenCallIds.add(callId)
        events.push(event)
        return
      }

      if (itemType === 'CollabAgentToolCall') {
        const callId = asString(item.id, `${recordId}:collab`)
        if (seenCallIds.has(callId)) return
        const status = asString(item.status, 'pending')
        const event: ToolEvent = {
          kind: 'tool',
          id: `${recordId}:collab`,
          ts,
          callId,
          tool: {
            name: 'other',
            rawTool: `collab_${asString(item.tool, 'agent')}`,
            raw: item,
          },
          status: status === 'completed' ? 'completed' : 'pending',
          output: isRecord(item.agents_states)
            ? JSON.stringify(item.agents_states, null, 2)
            : '',
        }
        seenCallIds.add(callId)
        events.push(event)
        return
      }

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
      // Codex 0.17x wraps nested tools in a JavaScript `exec` call. The real
      // tool activity is recorded separately as CommandExecution/FileChange.
      if (payloadType === 'custom_tool_call' && name.toLowerCase() === 'exec') return
      const callId = asOptionalString(payload.call_id) ?? asString(payload.id, `${recordId}:call`)
      const event: ToolEvent = {
        kind: 'tool',
        id: `${recordId}:tool`,
        ts,
        callId,
        tool: mapCodexTool(name, payload, directory),
        status: 'pending',
      }
      seenCallIds.add(callId)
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
  const { model, models, modelSwitches } = collectSessionModels(modelEntries)

  return {
    version: SESSION_FORMAT_VERSION,
    id: sessionId,
    source: 'codex',
    title,
    directory,
    createdAt: createdAt ?? events[0]?.ts,
    updatedAt: events.at(-1)?.ts,
    events,
    threadId,
    threadSource,
    agent,
    ...(model ? { model } : {}),
    ...(models ? { models } : {}),
    ...(modelSwitches ? { modelSwitches } : {}),
    ...(usage ? { usage } : {}),
    ...(sessionDurationMs > 0 ? { durationMs: sessionDurationMs } : {}),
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
      changes: changes.map((change) => ({ ...change, path: normalizePath(change.path) })),
      output: asOptionalString(payload.stdout),
    })
  }
  return results
}
