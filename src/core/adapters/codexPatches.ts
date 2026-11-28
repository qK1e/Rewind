import type { FileDelta, FsDelta, Session, ToolPatch } from '../model'
import { normalizePath } from '../engine/virtualFs'
import { resolveSessionPath } from './opencode'
import { collectPatchResults } from './codex'

interface PatchLine {
  type: ' ' | '-' | '+'
  text: string
}

export interface ParsedPatchFile {
  kind: 'add' | 'update' | 'delete'
  path: string
  moveTo?: string
  hunks: PatchLine[][]
  added: string[]
}

function patchPath(value: string): string {
  return value.trim()
}

export function parseApplyPatch(input: string): ParsedPatchFile[] {
  const result: ParsedPatchFile[] = []
  let current: ParsedPatchFile | null = null
  let hunk: PatchLine[] | null = null

  const finish = () => {
    if (current) result.push(current)
    current = null
    hunk = null
  }

  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine

    if (line.startsWith('*** Begin Patch') || line.startsWith('*** End Patch')) {
      if (line.startsWith('*** End Patch')) finish()
      continue
    }

    if (line.startsWith('*** Add File: ')) {
      finish()
      current = { kind: 'add', path: patchPath(line.slice('*** Add File: '.length)), hunks: [], added: [] }
      continue
    }

    if (line.startsWith('*** Update File: ')) {
      finish()
      current = {
        kind: 'update',
        path: patchPath(line.slice('*** Update File: '.length)),
        hunks: [],
        added: [],
      }
      continue
    }

    if (line.startsWith('*** Delete File: ')) {
      finish()
      result.push({ kind: 'delete', path: patchPath(line.slice('*** Delete File: '.length)), hunks: [], added: [] })
      continue
    }

    if (line.startsWith('*** Move to: ')) {
      if (current) current.moveTo = patchPath(line.slice('*** Move to: '.length))
      continue
    }

    if (!current) continue

    if (line.startsWith('@@')) {
      hunk = []
      current.hunks.push(hunk)
      continue
    }

    if (current.kind === 'add') {
      current.added.push(line.startsWith('+') ? line.slice(1) : line)
      continue
    }

    if (current.kind !== 'update') continue
    if (!hunk) {
      hunk = []
      current.hunks.push(hunk)
    }

    const prefix = line.charAt(0)
    if (prefix === ' ' || prefix === '-' || prefix === '+') {
      hunk.push({ type: prefix, text: line.slice(1) })
      continue
    }
    if (line.length === 0) {
      hunk.push({ type: ' ', text: '' })
      continue
    }
    // Строка не похожа на содержимое хунка: прекращаем разбор этого файла.
    hunk = null
  }

  finish()
  return result
}

function splitLines(content: string): { lines: string[]; trailingNewline: boolean } {
  const trailingNewline = content.endsWith('\n')
  const lines = content.split('\n')
  if (trailingNewline) lines.pop()
  return { lines, trailingNewline }
}

function findSequence(lines: string[], sequence: string[]): number {
  if (sequence.length === 0) return -1

  for (let index = 0; index + sequence.length <= lines.length; index += 1) {
    let matches = true
    for (let offset = 0; offset < sequence.length; offset += 1) {
      if (lines[index + offset] !== sequence[offset]) {
        matches = false
        break
      }
    }
    if (matches) return index
  }

  for (let index = 0; index + sequence.length <= lines.length; index += 1) {
    let matches = true
    for (let offset = 0; offset < sequence.length; offset += 1) {
      if (lines[index + offset].trim() !== sequence[offset].trim()) {
        matches = false
        break
      }
    }
    if (matches) return index
  }

  return -1
}

export function applyUnifiedDiff(before: string, diff: string): string | null {
  const { lines: originalLines, trailingNewline } = splitLines(before)
  let lines = originalLines
  let sawHunk = false
  const parsed = diff.split(/\r?\n/)
  let cursor = 0
  while (cursor < parsed.length) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(parsed[cursor])
    if (!header) {
      cursor += 1
      continue
    }
    sawHunk = true
    const removed: string[] = []
    const added: string[] = []
    cursor += 1
    while (cursor < parsed.length && !parsed[cursor].startsWith('@@ ')) {
      const line = parsed[cursor]
      if (line.startsWith('--- ') || line.startsWith('+++ ')) {
        cursor += 1
        continue
      }
      if (line.startsWith('\\')) {
        cursor += 1
        continue
      }
      if (line.startsWith('-')) {
        removed.push(line.slice(1))
      } else if (line.startsWith('+')) {
        added.push(line.slice(1))
      } else {
        const text = line.startsWith(' ') ? line.slice(1) : line
        removed.push(text)
        added.push(text)
      }
      cursor += 1
    }

    const index = findSequence(lines, removed)
    if (index < 0) return null
    lines = [...lines.slice(0, index), ...added, ...lines.slice(index + removed.length)]
  }

  if (!sawHunk) return null
  return lines.join('\n') + (trailingNewline && lines.length > 0 ? '\n' : '')
}

function addedContentFromDiff(diff: string): string {
  const lines = diff
    .split(/\r?\n/)
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1))
  return lines.length > 0 ? `${lines.join('\n')}\n` : ''
}

function inferredPatchKind(diff: string): 'create' | 'delete' | 'modify' {
  if (/^@@ -0,0 /.test(diff)) return 'create'
  if (/^@@ -\d+(?:,\d+)? \+0,0 @@/.test(diff)) return 'delete'
  return 'modify'
}

export function applyFilePatch(before: string, hunks: PatchLine[][]): string | null {
  const { lines: originalLines, trailingNewline } = splitLines(before)
  let lines = originalLines

  for (const hunk of hunks) {
    const removed = hunk.filter((line) => line.type !== '+').map((line) => line.text)
    const added = hunk.filter((line) => line.type !== '-').map((line) => line.text)
    const index = findSequence(lines, removed)
    if (index < 0) return null
    lines = [...lines.slice(0, index), ...added, ...lines.slice(index + removed.length)]
  }

  return lines.join('\n') + (trailingNewline && lines.length > 0 ? '\n' : '')
}

function addedContent(patch: ParsedPatchFile): string {
  return patch.added.length > 0 ? `${patch.added.join('\n')}\n` : ''
}

function absolutePath(path: string, directory?: string): string {
  return resolveSessionPath(path, directory)
}

function patchInput(raw: unknown): string | null {
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    const value = record.patch ?? record.input ?? record.arguments
    if (typeof value === 'string') return value
  }
  return null
}

function applyPatchChanges(
  changes: ToolPatch[],
  files: Map<string, string>,
  directory?: string,
): FileDelta[] {
  const changed: FileDelta[] = []

  for (const change of changes) {
    const path = absolutePath(change.path, directory)
    const before = files.get(path)
    const kind = change.kind ?? inferredPatchKind(change.diff)

    if (kind === 'delete') {
      if (before === undefined) continue
      files.delete(path)
      changed.push({ path, kind: 'delete', before, after: null })
      continue
    }

    if (kind === 'create') {
      const after =
        change.content !== undefined
          ? change.content
          : change.diff
            ? addedContentFromDiff(change.diff)
            : null
      if (after === null) continue
      files.set(path, after)
      changed.push({
        path,
        kind: before === undefined ? 'create' : 'modify',
        before: before ?? null,
        after,
      })
      continue
    }

    if (before === undefined) continue

    const after = applyUnifiedDiff(before, change.diff)
    if (after === null || after === before) continue

    if (change.movePath) {
      const target = absolutePath(change.movePath, directory)
      const targetBefore = files.get(target)
      files.delete(path)
      files.set(target, after)
      changed.push({ path, kind: 'delete', before, after: null })
      changed.push({
        path: target,
        kind: targetBefore === undefined ? 'create' : 'modify',
        before: targetBefore ?? null,
        after,
      })
      continue
    }

    files.set(path, after)
    changed.push({ path, kind: 'modify', before, after })
  }

  return changed
}

export function buildCodexDeltas(session: Session, records: unknown[]): FsDelta[] {
  const results = collectPatchResults(records)
  const files = new Map<string, string>()
  const deltas: FsDelta[] = []

  for (const event of session.events) {
    if (event.kind !== 'tool' || event.tool.name !== 'other') continue
    if (event.tool.rawTool !== 'apply_patch') continue

    const result = results.get(event.callId)
    const succeeded = result ? result.success : event.status === 'completed'
    if (!succeeded) continue

    const input = patchInput(event.tool.raw)
    const patches = event.patchChanges ?? []
    if (patches.length > 0 && (!input || !input.includes('*** Begin Patch'))) {
      const changed = applyPatchChanges(patches, files, session.directory)
      if (changed.length > 0) deltas.push({ eventId: event.id, files: changed })
      continue
    }

    if (!input) continue

    const changed: FileDelta[] = []

    for (const operation of parseApplyPatch(input)) {
      const path = absolutePath(operation.path, session.directory)
      const before = files.get(path)

      if (operation.kind === 'add') {
        const after = addedContent(operation)
        files.set(path, after)
        changed.push({ path, kind: before === undefined ? 'create' : 'modify', before: before ?? null, after })
        continue
      }

      if (before === undefined) continue

      if (operation.kind === 'delete') {
        files.delete(path)
        changed.push({ path, kind: 'delete', before, after: null })
        continue
      }

      const after = operation.hunks.length > 0 ? applyFilePatch(before, operation.hunks) : before
      if (after === null || after === before) continue

      if (operation.moveTo) {
        const target = absolutePath(operation.moveTo, session.directory)
        const targetBefore = files.get(target)
        files.delete(path)
        files.set(target, after)
        changed.push({ path, kind: 'delete', before, after: null })
        changed.push({
          path: target,
          kind: targetBefore === undefined ? 'create' : 'modify',
          before: targetBefore ?? null,
          after,
        })
        continue
      }

      files.set(path, after)
      changed.push({ path, kind: 'modify', before, after })
    }

    if (changed.length > 0) deltas.push({ eventId: event.id, files: changed })
  }

  return deltas
}

export function patchFilePaths(patch: string): string[] {
  return parseApplyPatch(patch).map((operation) => normalizePath(operation.path))
}
