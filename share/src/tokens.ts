import { timingSafeEqual } from 'node:crypto'

export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header
  if (!value) return null
  const match = /^Bearer\s+(.+)$/i.exec(value.trim())
  return match?.[1]?.trim() || null
}

/** Сравнение токенов без утечки длины по времени. */
export function tokensMatch(provided: string, expected: string): boolean {
  const actual = Buffer.from(provided, 'utf8')
  const wanted = Buffer.from(expected, 'utf8')
  if (actual.length !== wanted.length) return false
  return timingSafeEqual(actual, wanted)
}
