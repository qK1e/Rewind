import {
  collectSessionPaths,
  isAbsolutePath,
  sanitizeSessionPath,
} from '../core/export/sessionExport'
import type { Session } from '../core/model'

export const SHORTEN_TOOL_PATHS_KEY = 'rewind.shortenToolPaths.v1'

export interface FlagStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultFlagStorage(): FlagStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

/** Значение переключателя сокращения; по умолчанию включено, повреждённое значение — тоже. */
export function readShortenToolPaths(
  storage: FlagStorage | null = defaultFlagStorage(),
): boolean {
  try {
    return storage?.getItem(SHORTEN_TOOL_PATHS_KEY) !== '0'
  } catch {
    return true
  }
}

/** Сохраняет выбор переключателя; недоступное хранилище не мешает работе. */
export function writeShortenToolPaths(
  value: boolean,
  storage: FlagStorage | null = defaultFlagStorage(),
): void {
  try {
    storage?.setItem(SHORTEN_TOOL_PATHS_KEY, value ? '1' : '0')
  } catch {
    // Настройка может быть недоступна; сокращение продолжает работать в памяти запуска.
  }
}

function toForwardSlashes(path: string): string {
  return path.replace(/\\/g, '/')
}

function trimTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, '')
}

function isWindowsPath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

/**
 * Самый длинный общий каталог абсолютных путей. `undefined`, если общего
 * каталога нет или он сводится к одному корневому сегменту (`/`, `C:`).
 */
function commonDirectory(paths: readonly string[]): string | undefined {
  const unique = [...new Set(paths.map((path) => trimTrailingSlashes(toForwardSlashes(path))))]
  if (unique.length < 2) return undefined
  const segments = unique.map((path) => path.split('/'))
  const caseInsensitive = unique.some(isWindowsPath)
  const sameSegment = (left: string | undefined, right: string | undefined): boolean =>
    caseInsensitive
      ? (left ?? '').toLowerCase() === (right ?? '').toLowerCase()
      : (left ?? '') === (right ?? '')
  const first = segments[0]
  let length = 0
  while (length < first.length) {
    const segment = first[length]
    const shared = segments
      .slice(1)
      .every((parts) => length < parts.length && sameSegment(parts[length], segment))
    if (!shared) break
    length += 1
  }
  if (length <= 1) return undefined
  return first.slice(0, length).join('/') || undefined
}

/**
 * Рабочее пространство сессии: `session.directory`, если она абсолютна, иначе
 * общий каталог абсолютных путей из событий и изменений. `undefined`, если
 * определить не удалось — тогда пути не сокращаются.
 */
export function detectWorkspace(session: Session): string | undefined {
  const directory = session.directory?.trim()
  if (directory && isAbsolutePath(directory)) return directory
  return commonDirectory(collectSessionPaths(session).filter(isAbsolutePath))
}

/**
 * Сокращает путь для показа так же, как при экспорте и публикации: внутри
 * рабочего пространства — относительный путь, вне — имя файла. Без рабочего
 * пространства путь возвращается без изменений, данные сессии не мутируются.
 */
export function shortenToolPath(path: string, workspace?: string): string {
  if (!path || !workspace) return path
  return sanitizeSessionPath(path, workspace)
}
