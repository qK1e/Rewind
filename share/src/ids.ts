import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** 16 случайных байт в base64url без паддинга: 22 символа, безопасные для URL. */
export function generateShareId(): string {
  return randomBytes(16).toString('base64url')
}

/** Секрет отзыва: 32 случайных байта, возвращается клиенту только один раз. */
export function generateDeleteToken(): string {
  return randomBytes(32).toString('base64url')
}

/** Идентификатор комментария: 9 случайных байт в base64url, безопасен для URL. */
export function generateCommentId(): string {
  return randomBytes(9).toString('base64url')
}

export function hashDeleteToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

/** Сравнение секретов без утечки длины по времени. */
export function verifyDeleteToken(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashDeleteToken(token), 'utf8')
  const expected = Buffer.from(expectedHash, 'utf8')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

export const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/

export function isValidShareId(id: string): boolean {
  return SHARE_ID_PATTERN.test(id)
}
