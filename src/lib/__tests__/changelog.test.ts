import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  entriesBetween,
  entryForVersion,
  hasContent,
  parseChangelog,
} from '../changelog'

const SOURCE = `# Changelog

Вступление, которое не относится к версиям.

## [Unreleased]

## [1.2.0] - 2026-12-10

### Added

- Новая **функция** с \`code\`.

### Fixed

- Исправлена ошибка.

## [1.0.0] - 2026-12-02

### Added

- Первый релиз.

[Unreleased]: https://example.com/compare/v1.2.0...HEAD
[1.2.0]: https://example.com/releases/tag/v1.2.0
`

describe('parseChangelog', () => {
  it('parses versions, dates, categories and items', () => {
    const entries = parseChangelog(SOURCE)
    expect(entries.map((entry) => entry.version)).toEqual(['Unreleased', '1.2.0', '1.0.0'])
    expect(entries[1].date).toBe('2026-12-10')
    expect(entries[1].categories.map((category) => category.title)).toEqual(['Added', 'Fixed'])
    expect(entries[1].categories[0].items).toEqual(['Новая **функция** с `code`.'])
  })

  it('ignores the intro and link definitions', () => {
    const entries = parseChangelog(SOURCE)
    expect(entries.some((entry) => entry.loose.some((line) => line.startsWith('Вступление')))).toBe(false)
    expect(entries.some((entry) => entry.loose.some((line) => line.startsWith('[Unreleased]:')))).toBe(false)
  })

  it('keeps unknown lines as loose text', () => {
    const entries = parseChangelog('## [2.0.0] - 2026-12-12\n\nСвободный текст.\n')
    expect(entries[0].loose).toEqual(['Свободный текст.'])
  })

  it('falls back to plain text when there is no version heading', () => {
    const entries = parseChangelog('### Added\n\n- Строка без заголовка версии.\n')
    expect(entries).toHaveLength(1)
    expect(entries[0].version).toBe('')
    expect(entries[0].loose).toContain('### Added')
    expect(entries[0].loose).toContain('- Строка без заголовка версии.')
  })

  it('reports empty sections', () => {
    const entries = parseChangelog('## [Unreleased]\n\n## [1.0.0] - 2026-12-02\n')
    expect(hasContent(entries[0])).toBe(false)
    expect(entriesBetween(entries, null, '1.0.0')).toEqual([])
  })
})

describe('compareVersions', () => {
  it('orders releases and prereleases', () => {
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.2.0', '1.0.0')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-beta.1', '1.0.0-beta.2')).toBeLessThan(0)
  })
})

describe('entriesBetween', () => {
  const entries = parseChangelog(SOURCE)

  it('returns only the current version on a first run', () => {
    expect(entriesBetween(entries, null, '1.2.0').map((entry) => entry.version)).toEqual(['1.2.0'])
  })

  it('returns all versions between the saved and current versions', () => {
    expect(entriesBetween(entries, '1.0.0', '1.2.0').map((entry) => entry.version)).toEqual(['1.2.0'])
  })

  it('returns nothing when the version did not change', () => {
    expect(entriesBetween(entries, '1.2.0', '1.2.0')).toEqual([])
  })

  it('excludes Unreleased and empty sections', () => {
    const versions = entriesBetween(entries, null, '1.2.0').map((entry) => entry.version)
    expect(versions).not.toContain('Unreleased')
  })
})

describe('entryForVersion', () => {
  it('finds a released entry', () => {
    const entries = parseChangelog(SOURCE)
    expect(entryForVersion(entries, '1.0.0')?.categories[0].items).toEqual(['Первый релиз.'])
    expect(entryForVersion(entries, '9.9.9')).toBeNull()
  })
})
