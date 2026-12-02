import { describe, expect, it } from 'vitest'
import {
  generateDeleteToken,
  generateShareId,
  hashDeleteToken,
  isValidShareId,
  verifyDeleteToken,
} from '../src/ids.js'

describe('идентификаторы и секреты', () => {
  it('генерирует 22 символа base64url и не повторяется', () => {
    const ids = new Set<string>()
    for (let index = 0; index < 1_000; index += 1) {
      const id = generateShareId()
      expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/)
      expect(isValidShareId(id)).toBe(true)
      ids.add(id)
    }
    expect(ids.size).toBe(1_000)
  })

  it('генерирует 32-байтный секрет отзыва', () => {
    expect(generateDeleteToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('сравнивает секрет через хеш и timingSafeEqual', () => {
    const token = generateDeleteToken()
    const hash = hashDeleteToken(token)

    expect(hash).not.toBe(token)
    expect(verifyDeleteToken(token, hash)).toBe(true)
    expect(verifyDeleteToken(generateDeleteToken(), hash)).toBe(false)
    expect(verifyDeleteToken('', hash)).toBe(false)
  })

  it('отклоняет идентификаторы другой длины и с посторонними символами', () => {
    expect(isValidShareId('a'.repeat(21))).toBe(false)
    expect(isValidShareId('a'.repeat(23))).toBe(false)
    expect(isValidShareId('a'.repeat(21) + '!')).toBe(false)
  })
})
