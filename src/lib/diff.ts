export interface DiffStats {
  added: number
  removed: number
}

function splitLines(text: string): string[] {
  return text.length === 0 ? [] : text.split('\n')
}

export function changedLineNumbers(content: string, before: string): number[] {
  const left = splitLines(before)
  const right = splitLines(content)
  const limit = Math.min(left.length, right.length)

  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < limit - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const first = prefix + 1
  const last = right.length - suffix
  const lines: number[] = []
  for (let line = first; line <= last; line += 1) lines.push(line)
  return lines
}

export type UnifiedDiffLineKind = 'add' | 'del' | 'hunk' | 'meta' | 'context'

export interface UnifiedDiffLine {
  kind: UnifiedDiffLineKind
  text: string
}

function classifyDiffLine(line: string): UnifiedDiffLineKind {
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('Index: ')) return 'meta'
  if (line.startsWith('diff ') || line.startsWith('===')) return 'meta'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return 'context'
}

export function parseUnifiedDiff(patch: string): UnifiedDiffLine[] {
  const normalized = patch.replace(/\r\n/g, '\n')
  const lines = normalized.length === 0 ? [] : normalized.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.map((text) => ({ kind: classifyDiffLine(text), text }))
}

export function unifiedDiffStats(patch: string): DiffStats {
  let added = 0
  let removed = 0
  for (const line of parseUnifiedDiff(patch)) {
    if (line.kind === 'add') added += 1
    else if (line.kind === 'del') removed += 1
  }
  return { added, removed }
}

const DIFF_CONTEXT_LINES = 3

export function buildUnifiedDiff(path: string, before: string, after: string): string {
  if (before === after) return ''

  const left = splitLines(before)
  const right = splitLines(after)
  const limit = Math.min(left.length, right.length)

  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < limit - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const beforeEnd = left.length - suffix
  const afterEnd = right.length - suffix
  const contextStart = Math.max(0, prefix - DIFF_CONTEXT_LINES)
  const beforeContextEnd = Math.min(left.length, beforeEnd + DIFF_CONTEXT_LINES)
  const afterContextEnd = Math.min(right.length, afterEnd + DIFF_CONTEXT_LINES)
  const oldLines = left.slice(contextStart, beforeContextEnd)
  const newLines = right.slice(contextStart, afterContextEnd)
  const oldStart = oldLines.length === 0 ? contextStart : contextStart + 1
  const newStart = newLines.length === 0 ? contextStart : contextStart + 1

  const body: string[] = []
  for (let index = contextStart; index < prefix; index += 1) body.push(` ${left[index]}`)
  for (let index = prefix; index < beforeEnd; index += 1) body.push(`-${left[index]}`)
  for (let index = prefix; index < afterEnd; index += 1) body.push(`+${right[index]}`)
  for (let index = beforeEnd; index < beforeContextEnd; index += 1) body.push(` ${left[index]}`)

  return [
    `--- ${path}`,
    `+++ ${path}`,
    `@@ -${oldStart},${oldLines.length} +${newStart},${newLines.length} @@`,
    ...body,
  ].join('\n') + '\n'
}

export function diffLineStats(before: string, after: string): DiffStats {
  const left = before.length === 0 ? [] : before.split('\n')
  const right = after.length === 0 ? [] : after.split('\n')
  const limit = Math.min(left.length, right.length)

  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < limit - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1
  }

  return {
    added: right.length - prefix - suffix,
    removed: left.length - prefix - suffix,
  }
}
