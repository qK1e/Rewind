import { describe, expect, it } from 'vitest'
import { highlightCode, loadCodeLanguage, normalizeCodeLanguage } from './codeHighlight'

describe('normalizeCodeLanguage', () => {
  it('maps fence aliases to known languages', () => {
    expect(normalizeCodeLanguage('TypeScript')).toBe('ts')
    expect(normalizeCodeLanguage('tsx')).toBe('tsx')
    expect(normalizeCodeLanguage('javascript')).toBe('js')
    expect(normalizeCodeLanguage('HTML')).toBe('html')
    expect(normalizeCodeLanguage('markdown')).toBe('md')
  })

  it('rejects empty and unknown languages', () => {
    expect(normalizeCodeLanguage(null)).toBeNull()
    expect(normalizeCodeLanguage('')).toBeNull()
    expect(normalizeCodeLanguage('brainfuck')).toBeNull()
  })
})

describe('highlightCode', () => {
  it('keeps the source text and marks TypeScript keywords', async () => {
    const language = await loadCodeLanguage('ts')
    expect(language).not.toBeNull()

    const code = 'const value = 1'
    const tokens = highlightCode(code, language!)
    expect(tokens.map((token) => token.text).join('')).toBe(code)
    expect(tokens.some((token) => token.className === 'tok-keyword')).toBe(true)
  })

  it('returns null for a language without a parser', async () => {
    await expect(loadCodeLanguage('brainfuck')).resolves.toBeNull()
  })
})
