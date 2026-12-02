export interface ShareRoute {
  id: string
}

const SHARE_PATH = /^\/s\/([^/]+)\/?$/

/**
 * Разбирает маршрут просмотра `/s/<id>`. Любой другой путь возвращает null,
 * чтобы приложение работало в обычном режиме.
 */
export function parseShareRoute(pathname: string): ShareRoute | null {
  const match = SHARE_PATH.exec(pathname)
  if (!match?.[1]) return null
  let id = match[1]
  try {
    id = decodeURIComponent(id)
  } catch {
    // Некорректный процентный escape остаётся как есть и приведёт к 404.
  }
  return { id }
}

/** Просмотр опубликованной сессии всегда читает API того же origin. */
export function shareViewerBaseUrl(origin?: string): string {
  if (origin) return origin
  if (typeof window === 'undefined') return ''
  return window.location.origin
}
