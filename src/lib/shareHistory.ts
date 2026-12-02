export const SHARE_HISTORY_KEY = 'rewind.share.links.v1'
export const SHARE_HISTORY_LIMIT = 20

export interface ShareLinkRecord {
  id: string
  url: string
  expiresAt: string
  deleteToken: string
  title: string
  createdAt: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRecord(value: unknown): ShareLinkRecord | null {
  if (!isRecord(value)) return null
  if (
    typeof value.id !== 'string' ||
    typeof value.url !== 'string' ||
    typeof value.expiresAt !== 'string' ||
    typeof value.deleteToken !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.createdAt !== 'number'
  ) {
    return null
  }
  if (Number.isNaN(Date.parse(value.expiresAt))) return null
  return {
    id: value.id,
    url: value.url,
    expiresAt: value.expiresAt,
    deleteToken: value.deleteToken,
    title: value.title,
    createdAt: value.createdAt,
  }
}

/** Убирает истёкшие и повторные записи, оставляя самые новые. */
export function cleanShareLinks(
  links: readonly ShareLinkRecord[],
  now: number = Date.now(),
): ShareLinkRecord[] {
  const seen = new Set<string>()
  const result: ShareLinkRecord[] = []
  for (const link of [...links].sort((left, right) => right.createdAt - left.createdAt)) {
    if (Date.parse(link.expiresAt) <= now) continue
    if (seen.has(link.id)) continue
    seen.add(link.id)
    result.push(link)
    if (result.length >= SHARE_HISTORY_LIMIT) break
  }
  return result
}

function storageOrDefault(storage: Storage | null | undefined): Storage | null {
  if (storage !== undefined) return storage
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function writeLinks(storage: Storage | null, links: readonly ShareLinkRecord[]): void {
  if (!storage) return
  try {
    storage.setItem(SHARE_HISTORY_KEY, JSON.stringify(links))
  } catch {
    // Приватный режим может запрещать запись.
  }
}

export function loadShareLinks(
  storage: Storage | null | undefined = undefined,
  now: number = Date.now(),
): ShareLinkRecord[] {
  const target = storageOrDefault(storage)
  if (!target) return []

  let raw: string | null
  try {
    raw = target.getItem(SHARE_HISTORY_KEY)
  } catch {
    return []
  }
  if (!raw) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    writeLinks(target, [])
    return []
  }
  if (!Array.isArray(parsed)) {
    writeLinks(target, [])
    return []
  }

  const cleaned = cleanShareLinks(
    parsed.map(parseRecord).filter((link): link is ShareLinkRecord => link !== null),
    now,
  )
  if (JSON.stringify(cleaned) !== JSON.stringify(parsed)) writeLinks(target, cleaned)
  return cleaned
}

export function addShareLink(
  record: ShareLinkRecord,
  storage: Storage | null | undefined = undefined,
  now: number = Date.now(),
): ShareLinkRecord[] {
  const target = storageOrDefault(storage)
  const links = cleanShareLinks(
    [record, ...loadShareLinks(target, now).filter((link) => link.id !== record.id)],
    now,
  )
  writeLinks(target, links)
  return links
}

export function removeShareLink(
  id: string,
  storage: Storage | null | undefined = undefined,
  now: number = Date.now(),
): ShareLinkRecord[] {
  const target = storageOrDefault(storage)
  const links = loadShareLinks(target, now).filter((link) => link.id !== id)
  writeLinks(target, links)
  return links
}

export function clearShareLinkHistory(storage: Storage | null | undefined = undefined): void {
  const target = storageOrDefault(storage)
  if (!target) return
  try {
    target.removeItem(SHARE_HISTORY_KEY)
  } catch {
    // ignore
  }
}
