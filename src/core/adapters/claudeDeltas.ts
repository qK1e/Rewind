import { isRecord, type FileDelta, type FsDelta, type Session, type ToolCall } from '../model'
import { applyEdit, applySedSubstitution, normalizePath } from '../engine/virtualFs'
import { parseBashMutation } from './claudeBash'
import { collectClaudeToolResults } from './claude'
import { resolveSessionPath } from './opencode'

function stringValue(
  record: Record<string, unknown> | undefined,
  ...keys: string[]
): string | undefined {
  if (!record) return undefined
  for (const key of keys) {
    if (typeof record[key] === 'string') return record[key]
  }
  return undefined
}

function targetPath(
  tool: ToolCall,
  result: Record<string, unknown> | undefined,
  directory?: string,
): string {
  const fromTool =
    tool.name === 'write_file' || tool.name === 'edit_file' || tool.name === 'multi_edit'
      ? tool.path
      : ''
  const path = fromTool || stringValue(result, 'filePath') || ''
  return normalizePath(resolveSessionPath(path, directory))
}

function deltaForTool(
  tool: ToolCall,
  result: Record<string, unknown> | undefined,
  known: Map<string, string>,
  baseline: Map<string, string>,
  directory?: string,
): FileDelta | null {
  if (tool.name === 'write_file') {
    const path = targetPath(tool, result, directory)
    const after = stringValue(result, 'content') ?? tool.content
    const hasOriginal = result !== undefined && 'originalFile' in result
    const original = hasOriginal
      ? typeof result.originalFile === 'string'
        ? result.originalFile
        : null
      : known.get(path)
    if (typeof original === 'string' && !baseline.has(path)) baseline.set(path, original)
    known.set(path, after)
    if (original === after) return null
    return {
      path,
      kind: original === undefined || original === null ? 'create' : 'modify',
      before: original ?? null,
      after,
    }
  }

  if (tool.name === 'edit_file') {
    const path = targetPath(tool, result, directory)
    const structuredOriginal = stringValue(result, 'originalFile')
    if (structuredOriginal !== undefined && !baseline.has(path)) {
      baseline.set(path, structuredOriginal)
    }
    const before = structuredOriginal ?? known.get(path)
    if (before === undefined) return null

    const oldString = stringValue(result, 'oldString') ?? tool.oldString
    const newString = stringValue(result, 'newString') ?? tool.newString
    const replaceAll =
      typeof result?.replaceAll === 'boolean' ? result.replaceAll : tool.replaceAll
    const edit = applyEdit(before, oldString, newString, replaceAll)
    if (!edit.ok) return null

    known.set(path, edit.after)
    if (edit.after === before) return null
    return { path, kind: 'modify', before, after: edit.after }
  }

  if (tool.name === 'multi_edit') {
    if (tool.edits.length === 0) return null
    const path = targetPath(tool, result, directory)
    const structuredOriginal = stringValue(result, 'originalFileContents', 'originalFile')
    if (structuredOriginal !== undefined && !baseline.has(path)) {
      baseline.set(path, structuredOriginal)
    }
    const before = structuredOriginal ?? known.get(path)
    if (before === undefined) return null

    let after = before
    for (const edit of tool.edits) {
      const applied = applyEdit(after, edit.oldString, edit.newString, edit.replaceAll)
      if (!applied.ok) return null
      after = applied.after
    }

    known.set(path, after)
    if (after === before) return null
    return { path, kind: 'modify', before, after }
  }

  return null
}

function resolvePath(path: string, directory?: string): string {
  return normalizePath(resolveSessionPath(path, directory))
}

const CELL_SOURCE_LINE = /[^\n]*\n|[^\n]+$/g

export function notebookSourceLines(source: string): string[] {
  return source.match(CELL_SOURCE_LINE) ?? []
}

function notebookIndent(text: string): string | number {
  const match = text.match(/\n([ \t]+)["[]/)
  return match ? match[1] : 2
}

function serializeNotebook(value: unknown, original: string): string {
  const text = JSON.stringify(value, null, notebookIndent(original))
  return original.endsWith('\n') ? `${text}\n` : text
}

function notebookFileDelta(
  tool: Extract<ToolCall, { name: 'notebook_edit' }>,
  known: Map<string, string>,
  directory?: string,
): FileDelta | null {
  if (tool.editMode !== 'replace' || tool.newSource === undefined) return null

  const path = resolvePath(tool.path, directory)
  const before = known.get(path)
  if (before === undefined) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(before)
  } catch {
    return null
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.cells)) return null

  const cell = parsed.cells.find(
    (candidate) => isRecord(candidate) && candidate.id === tool.cellId,
  )
  if (!isRecord(cell)) return null

  cell.source = notebookSourceLines(tool.newSource)
  const after = serializeNotebook(parsed, before)
  known.set(path, after)
  if (after === before) return null
  return { path, kind: 'modify', before, after }
}

function bashDeltas(
  tool: Extract<ToolCall, { name: 'bash' }>,
  result: Record<string, unknown> | undefined,
  known: Map<string, string>,
  baseline: Map<string, string>,
  directory?: string,
): FileDelta[] {
  if (!result || result.interrupted === true) return []

  const mutation = parseBashMutation(tool.command)
  if (!mutation) return []

  if (mutation.kind === 'delete') {
    const files: FileDelta[] = []
    for (const target of mutation.paths) {
      const resolved = resolvePath(target, directory)
      const path = mutation.recursive ? resolved.replace(/\/+$/, '') : resolved
      if (mutation.recursive) {
        const matches = [...known.keys()].filter(
          (key) => key === path || key.startsWith(`${path}/`),
        )
        for (const key of matches) {
          const before = known.get(key)
          if (before === undefined) continue
          known.delete(key)
          files.push({ path: key, kind: 'delete', before, after: null })
        }
        continue
      }

      const before = known.get(path)
      if (before === undefined) continue
      known.delete(path)
      files.push({ path, kind: 'delete', before, after: null })
    }
    return files
  }

  if (mutation.kind === 'move') {
    const from = resolvePath(mutation.from, directory)
    const to = resolvePath(mutation.to, directory)
    if (!known.has(from) || known.has(to) || from === to) return []
    const content = known.get(from) ?? ''
    known.delete(from)
    known.set(to, content)
    return [
      { path: from, kind: 'delete', before: content, after: null },
      { path: to, kind: 'create', before: null, after: content },
    ]
  }

  if (mutation.kind === 'copy') {
    const from = resolvePath(mutation.from, directory)
    const to = resolvePath(mutation.to, directory)
    if (from === to) return []
    const content = known.get(from)
    if (content === undefined) return []
    for (const key of known.keys()) {
      if (key.startsWith(`${to}/`)) return []
    }
    const before = known.get(to)
    known.set(to, content)
    if (before === content) return []
    return [
      {
        path: to,
        kind: before === undefined ? 'create' : 'modify',
        before: before ?? null,
        after: content,
      },
    ]
  }

  if (mutation.kind === 'sed') {
    const path = resolvePath(mutation.path, directory)
    const before = known.get(path)
    if (before === undefined) return []
    const after = applySedSubstitution(
      before,
      mutation.pattern,
      mutation.replacement,
      mutation.global,
    )
    if (after === before) return []
    known.set(path, after)
    return [{ path, kind: 'modify', before, after }]
  }

  if (mutation.kind === 'restore') {
    const files: FileDelta[] = []
    for (const target of mutation.paths) {
      const path = resolvePath(target, directory)
      const restored = baseline.get(path)
      if (restored === undefined) continue
      const before = known.get(path)
      if (before === restored) continue
      known.set(path, restored)
      files.push({
        path,
        kind: before === undefined ? 'create' : 'modify',
        before: before ?? null,
        after: restored,
      })
    }
    return files
  }

  const path = resolvePath(mutation.path, directory)
  const before = known.get(path)
  known.set(path, mutation.content)
  if (before === mutation.content) return []
  return [
    {
      path,
      kind: before === undefined ? 'create' : 'modify',
      before: before ?? null,
      after: mutation.content,
    },
  ]
}

export function buildClaudeDeltas(session: Session, records: unknown[]): FsDelta[] {
  const results = collectClaudeToolResults(records)
  const known = new Map<string, string>()
  const baseline = new Map<string, string>()
  const deltas: FsDelta[] = []

  for (const event of session.events) {
    if (event.kind !== 'tool' || event.status !== 'completed' || event.isError) continue

    if (event.tool.name === 'read_file') {
      if (event.tool.content !== undefined) {
        const path = normalizePath(event.tool.path)
        known.set(path, event.tool.content)
        if (!baseline.has(path)) baseline.set(path, event.tool.content)
      }
      continue
    }

    const result = results.get(event.callId)
    if (result?.userModified === true) continue

    if (event.tool.name === 'bash') {
      const files = bashDeltas(event.tool, result, known, baseline, session.directory)
      if (files.length > 0) deltas.push({ eventId: event.id, files })
      continue
    }

    if (event.tool.name === 'notebook_edit') {
      const file = notebookFileDelta(event.tool, known, session.directory)
      if (file) deltas.push({ eventId: event.id, files: [file] })
      continue
    }

    const file = deltaForTool(event.tool, result, known, baseline, session.directory)
    if (file) deltas.push({ eventId: event.id, files: [file] })
  }

  return deltas
}
