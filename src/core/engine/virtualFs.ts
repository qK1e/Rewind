import type { ToolCall } from '../model'

export type MutationKind = 'create' | 'modify' | 'conflict'

export interface FsMutation {
  path: string
  before: string
  after: string
  kind: MutationKind
  conflict: boolean
}

export interface FileSeed {
  path: string
  content: string
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '')
}

export interface EditResult {
  after: string
  ok: boolean
}

export function applyEdit(
  before: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
): EditResult {
  if (oldString.length === 0) return { after: before, ok: false }
  if (!before.includes(oldString)) return { after: before, ok: false }
  if (replaceAll) return { after: before.split(oldString).join(newString), ok: true }
  const index = before.indexOf(oldString)
  return {
    after: before.slice(0, index) + newString + before.slice(index + oldString.length),
    ok: true,
  }
}

export function applySedSubstitution(
  before: string,
  pattern: string,
  replacement: string,
  global: boolean,
): string {
  if (pattern.length === 0) return before

  const lines = before.split('\n')
  const replaced = lines.map((line) => {
    if (!line.includes(pattern)) return line
    if (global) return line.split(pattern).join(replacement)
    const index = line.indexOf(pattern)
    return line.slice(0, index) + replacement + line.slice(index + pattern.length)
  })
  return replaced.join('\n')
}

export class VirtualFs {
  private files = new Map<string, string>()

  get(path: string): string | undefined {
    return this.files.get(normalizePath(path))
  }

  has(path: string): boolean {
    return this.files.has(normalizePath(path))
  }

  snapshot(): Map<string, string> {
    return new Map(this.files)
  }

  reconstruct(path: string, content: string): void {
    this.files.set(normalizePath(path), content)
  }

  forget(path: string): void {
    this.files.delete(normalizePath(path))
  }

  list(): string[] {
    return [...this.files.keys()].sort()
  }

  seed(path: string, content: string): FileSeed | null {
    const normalized = normalizePath(path)
    if (this.files.has(normalized)) return null
    this.files.set(normalized, content)
    return { path: normalized, content }
  }

  apply(tool: ToolCall): FsMutation | null {
    if (tool.name === 'write_file') {
      const path = normalizePath(tool.path)
      const before = this.files.get(path)
      this.files.set(path, tool.content)
      return {
        path,
        before: before ?? '',
        after: tool.content,
        kind: before === undefined ? 'create' : 'modify',
        conflict: false,
      }
    }

    if (tool.name === 'edit_file') {
      const path = normalizePath(tool.path)
      const before = this.files.get(path)
      if (before === undefined) {
        return { path, before: '', after: '', kind: 'conflict', conflict: true }
      }
      const result = applyEdit(before, tool.oldString, tool.newString, tool.replaceAll)
      if (!result.ok) {
        return { path, before, after: before, kind: 'conflict', conflict: true }
      }
      this.files.set(path, result.after)
      return { path, before, after: result.after, kind: 'modify', conflict: false }
    }

    if (tool.name === 'multi_edit') {
      if (tool.edits.length === 0) return null
      const path = normalizePath(tool.path)
      const before = this.files.get(path)
      if (before === undefined) {
        return { path, before: '', after: '', kind: 'conflict', conflict: true }
      }
      let after = before
      for (const edit of tool.edits) {
        const result = applyEdit(after, edit.oldString, edit.newString, edit.replaceAll)
        if (!result.ok) {
          return { path, before, after: before, kind: 'conflict', conflict: true }
        }
        after = result.after
      }
      this.files.set(path, after)
      return { path, before, after, kind: 'modify', conflict: false }
    }

    return null
  }
}
