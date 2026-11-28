import { describe, expect, it } from 'vitest'
import { isContentKnown, resolveDisplayPath } from './codePanel'

function knownPaths(...paths: string[]): (path: string) => boolean {
  return (path) => paths.includes(path)
}

describe('resolveDisplayPath', () => {
  const base = {
    selectedPath: null,
    autoPath: null,
    autoVisible: false,
    patchPath: null,
    filePaths: [] as readonly string[],
    hasContent: knownPaths(),
  }

  it('keeps the user-selected path', () => {
    expect(
      resolveDisplayPath({
        ...base,
        selectedPath: 'src/selected.ts',
        autoPath: 'src/auto.ts',
        autoVisible: true,
      }),
    ).toBe('src/selected.ts')
  })

  it('uses the visible automatic path of the active step', () => {
    expect(
      resolveDisplayPath({
        ...base,
        autoPath: 'src/auto.ts',
        autoVisible: true,
        hasContent: knownPaths('src/auto.ts'),
      }),
    ).toBe('src/auto.ts')
  })

  it('uses a patch path when the active step provides a diff', () => {
    expect(
      resolveDisplayPath({
        ...base,
        patchPath: 'src/patched.ts',
        filePaths: ['src/known.ts'],
        hasContent: knownPaths('src/known.ts'),
      }),
    ).toBe('src/patched.ts')
  })

  it('skips patch-only paths when no patch is available', () => {
    expect(
      resolveDisplayPath({
        ...base,
        filePaths: ['src/patched.ts', 'src/known.ts'],
        hasContent: knownPaths('src/known.ts'),
      }),
    ).toBe('src/known.ts')
  })

  it('returns null when no path has known content', () => {
    expect(
      resolveDisplayPath({
        ...base,
        filePaths: ['src/patched.ts'],
        hasContent: knownPaths(),
      }),
    ).toBeNull()
  })
})

describe('isContentKnown', () => {
  it('is known when the file exists in the reconstruction', () => {
    expect(isContentKnown('src/known.ts', new Map([['src/known.ts', '']]), null)).toBe(true)
  })

  it('is known when the active change has before content', () => {
    expect(isContentKnown('src/deleted.ts', new Map(), 'old content')).toBe(true)
  })

  it('is unknown without reconstruction content and before state', () => {
    expect(isContentKnown('src/patched.ts', new Map(), null)).toBe(false)
    expect(isContentKnown(null, new Map(), null)).toBe(false)
  })
})
