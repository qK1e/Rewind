import type { FsDelta, Session, ToolCall, ToolPatch } from '../model'

const WINDOWS_ABSOLUTE = /^[a-zA-Z]:[\\/]/
const UNC_ABSOLUTE = /^\\\\/
const POSIX_ABSOLUTE = /^\//

export function isAbsolutePath(path: string): boolean {
  return WINDOWS_ABSOLUTE.test(path) || UNC_ABSOLUTE.test(path) || POSIX_ABSOLUTE.test(path)
}

function toForwardSlashes(path: string): string {
  return path.replace(/\\/g, '/')
}

function trimTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, '')
}

function isWindowsRoot(root: string): boolean {
  return WINDOWS_ABSOLUTE.test(root) || UNC_ABSOLUTE.test(root)
}

export function pathBaseName(path: string): string {
  const parts = toForwardSlashes(path).split('/').filter(Boolean)
  return parts.at(-1) ?? path
}

function pathWithinProject(root: string, path: string): boolean {
  const normalizedRoot = trimTrailingSlashes(toForwardSlashes(root))
  const normalizedPath = toForwardSlashes(path)
  if (isWindowsRoot(root)) {
    const lowerRoot = normalizedRoot.toLowerCase()
    const lowerPath = normalizedPath.toLowerCase()
    return lowerPath === lowerRoot || lowerPath.startsWith(`${lowerRoot}/`)
  }
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`)
}

/**
 * Приводит путь к переносимому виду: внутри проекта — относительный путь,
 * вне проекта — только имя файла. Уже относительные пути не меняются.
 */
export function sanitizeSessionPath(path: string, projectRoot?: string): string {
  if (!path) return path
  if (!isAbsolutePath(path)) return toForwardSlashes(path).replace(/^\.\//, '')

  if (projectRoot && pathWithinProject(projectRoot, path)) {
    const root = trimTrailingSlashes(toForwardSlashes(projectRoot))
    const relative = toForwardSlashes(path).slice(root.length).replace(/^\/+/, '')
    return relative || '.'
  }

  return pathBaseName(path)
}

/** Собирает все пути, встречающиеся в вызовах инструментов, патчах и дельтах. */
export function collectSessionPaths(session: Session): string[] {
  const paths = new Set<string>()
  const add = (path: string | undefined) => {
    if (path) paths.add(path)
  }

  for (const event of session.events) {
    if (event.kind !== 'tool') continue
    const tool = event.tool
    switch (tool.name) {
      case 'write_file':
      case 'edit_file':
      case 'multi_edit':
      case 'notebook_edit':
      case 'read_file':
      case 'list_files':
        add(tool.path)
        break
      case 'search':
        add(tool.path)
        break
      case 'bash':
        add(tool.workdir)
        break
      default:
        break
    }
    for (const change of event.patchChanges ?? []) {
      add(change.path)
      add(change.movePath)
    }
  }

  for (const delta of session.fsDeltas ?? []) {
    for (const file of delta.files) add(file.path)
  }

  return [...paths]
}

type PathReplacements = Array<[from: string, to: string]>

function buildPathReplacements(session: Session, projectRoot?: string): PathReplacements {
  const replacements = new Map<string, string>()
  for (const path of collectSessionPaths(session)) {
    const sanitized = sanitizeSessionPath(path, projectRoot)
    if (sanitized === path) continue
    replacements.set(path, sanitized)
    replacements.set(toForwardSlashes(path), sanitized)
    replacements.set(toForwardSlashes(path).replace(/\//g, '\\'), sanitized)
  }
  return [...replacements.entries()].sort((left, right) => right[0].length - left[0].length)
}

function replaceRoot(text: string, projectRoot: string | undefined, replacement: string): string {
  if (!projectRoot) return text
  const variants = new Set([
    projectRoot,
    toForwardSlashes(projectRoot),
    toForwardSlashes(projectRoot).replace(/\//g, '\\'),
  ])
  let result = text
  for (const variant of [...variants].sort((left, right) => right.length - left.length)) {
    if (variant) result = result.split(variant).join(replacement)
  }
  return result
}

function scrubHomeDirectories(text: string): string {
  return text
    .replace(/[a-zA-Z]:[\\/]Users[\\/][^\\/\s"'<>|]+/g, '~')
    .replace(/\/home\/[^/\s"'<>|]+/g, '~')
    .replace(/\/Users\/[^/\s"'<>|]+/g, '~')
}

function sanitizeText(text: string, replacements: PathReplacements, projectRoot?: string): string {
  let result = text
  for (const [from, to] of replacements) result = result.split(from).join(to)
  result = replaceRoot(result, projectRoot, '.')
  return scrubHomeDirectories(result)
}

function sanitizeTool(
  tool: ToolCall,
  replacements: PathReplacements,
  projectRoot?: string,
): ToolCall {
  switch (tool.name) {
    case 'write_file':
    case 'edit_file':
    case 'multi_edit':
    case 'notebook_edit':
    case 'read_file':
    case 'list_files':
      return { ...tool, path: sanitizeSessionPath(tool.path, projectRoot) }
    case 'bash':
      return {
        ...tool,
        command: sanitizeText(tool.command, replacements, projectRoot),
        ...(tool.workdir
          ? { workdir: sanitizeSessionPath(tool.workdir, projectRoot) }
          : {}),
      }
    case 'search':
      return {
        ...tool,
        ...(tool.path ? { path: sanitizeSessionPath(tool.path, projectRoot) } : {}),
      }
    default:
      return tool
  }
}

function sanitizePatchChange(
  change: ToolPatch,
  replacements: PathReplacements,
  projectRoot?: string,
): ToolPatch {
  return {
    ...change,
    path: sanitizeSessionPath(change.path, projectRoot),
    ...(change.movePath
      ? { movePath: sanitizeSessionPath(change.movePath, projectRoot) }
      : {}),
    diff: sanitizeText(change.diff, replacements, projectRoot),
  }
}

function sanitizeDeltas(deltas: FsDelta[], projectRoot?: string): FsDelta[] {
  return deltas.map((delta) => ({
    eventId: delta.eventId,
    files: delta.files.map((file) => ({
      ...file,
      path: sanitizeSessionPath(file.path, projectRoot),
    })),
  }))
}

function cloneSession(session: Session): Session {
  return JSON.parse(JSON.stringify(session)) as Session
}

/**
 * Возвращает копию сессии без локальных абсолютных путей и служебных
 * идентификаторов. Исходная сессия плеера не мутируется.
 */
export function sanitizeSession(session: Session): Session {
  const sanitized = cloneSession(session)
  const projectRoot = sanitized.directory
  const replacements = buildPathReplacements(sanitized, projectRoot)

  if (projectRoot && isAbsolutePath(projectRoot)) {
    sanitized.directory = pathBaseName(projectRoot)
  }
  if (isAbsolutePath(sanitized.id)) sanitized.id = pathBaseName(sanitized.id)

  delete sanitized.origin
  delete sanitized.threadId
  delete sanitized.threadSource
  delete sanitized.agent

  for (const event of sanitized.events) {
    delete event.agent
    if (event.kind !== 'tool') continue

    event.tool = sanitizeTool(event.tool, replacements, projectRoot)
    if (event.output !== undefined) {
      event.output = sanitizeText(event.output, replacements, projectRoot)
    }
    if (event.patch !== undefined) {
      event.patch = sanitizeText(event.patch, replacements, projectRoot)
    }
    if (event.patchChanges) {
      event.patchChanges = event.patchChanges.map((change) =>
        sanitizePatchChange(change, replacements, projectRoot),
      )
    }
  }

  if (sanitized.fsDeltas) {
    sanitized.fsDeltas = sanitizeDeltas(sanitized.fsDeltas, projectRoot)
  }
  if (sanitized.notes) {
    sanitized.notes = sanitized.notes.map((note) => ({
      ...note,
      target:
        note.target.kind === 'change'
          ? {
              ...note.target,
              path: sanitizeSessionPath(note.target.path, projectRoot),
            }
          : note.target,
      text: sanitizeText(note.text, replacements, projectRoot),
    }))
  }
  if (sanitized.reconstruction?.reason !== undefined) {
    sanitized.reconstruction = {
      status: 'unavailable',
      reason: sanitizeText(sanitized.reconstruction.reason, replacements, projectRoot),
    }
  }

  return sanitized
}

/** Сериализует сессию в `session.v1` с завершающим переводом строки. */
export function serializeSession(session: Session): string {
  return `${JSON.stringify(sanitizeSession(session), null, 2)}\n`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function stripUnsafeFileNameChars(text: string): string {
  const invalid = '<>:"/\\|?*'
  let result = ''
  for (const char of text) {
    result += char.charCodeAt(0) < 32 || invalid.includes(char) ? ' ' : char
  }
  return result
}

export function sessionExportFileName(
  session: Pick<Session, 'source' | 'title'>,
  now: Date = new Date(),
): string {
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
  const slug = stripUnsafeFileNameChars(session.title)
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 60)
    .replace(/[.-]+$/g, '')
  return `rewind-${session.source}-${slug || 'session'}-${date}.json`
}
