import type { FileDelta, FsDelta, Session, ToolCall } from '../model'
import { applyEdit, normalizePath } from '../engine/virtualFs'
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
  directory?: string,
): FileDelta | null {
  if (tool.name === 'write_file') {
    const path = targetPath(tool, result, directory)
    const after = stringValue(result, 'content') ?? tool.content
    const original =
      result && 'originalFile' in result
        ? typeof result.originalFile === 'string'
          ? result.originalFile
          : null
        : known.get(path)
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
    const before = stringValue(result, 'originalFile') ?? known.get(path)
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
    const before =
      stringValue(result, 'originalFileContents', 'originalFile') ?? known.get(path)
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

export function buildClaudeDeltas(session: Session, records: unknown[]): FsDelta[] {
  const results = collectClaudeToolResults(records)
  const known = new Map<string, string>()
  const deltas: FsDelta[] = []

  for (const event of session.events) {
    if (event.kind !== 'tool' || event.status !== 'completed' || event.isError) continue

    if (event.tool.name === 'read_file') {
      if (event.tool.content !== undefined) {
        known.set(normalizePath(event.tool.path), event.tool.content)
      }
      continue
    }

    const result = results.get(event.callId)
    if (result?.userModified === true) continue

    const file = deltaForTool(event.tool, result, known, session.directory)
    if (file) deltas.push({ eventId: event.id, files: [file] })
  }

  return deltas
}
