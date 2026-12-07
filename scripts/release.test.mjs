import { describe, expect, it } from 'vitest'
import {
  compareVersion,
  extractSection,
  formatDate,
  parseSections,
  prepareChangelog,
  readCargoLockVersion,
  readCargoPackageVersion,
  replaceCargoLockVersion,
  replaceCargoPackageVersion,
  replaceTauriVersion,
  sectionHasNotes,
  updateChangelogLinks,
  validateVersion,
} from './release.mjs'

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- Новая функция

## [1.0.0] - 2026-12-02

### Added

- Первый релиз

[Unreleased]: https://github.com/qK1e/Rewind/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/qK1e/Rewind/releases/tag/v1.0.0
`

describe('validateVersion', () => {
  it('accepts semver versions', () => {
    expect(validateVersion('1.0.0')).toBe('1.0.0')
    expect(validateVersion('1.2.3-beta.1')).toBe('1.2.3-beta.1')
  })

  it('rejects versions with a tag prefix or missing parts', () => {
    expect(() => validateVersion('v1.0.0')).toThrow()
    expect(() => validateVersion('1.0')).toThrow()
    expect(() => validateVersion('')).toThrow()
  })
})

describe('compareVersion', () => {
  it('returns the version when it matches', () => {
    expect(compareVersion('1.0.0', '1.0.0', 'package.json')).toBe('1.0.0')
  })

  it('names the source when versions differ', () => {
    expect(() => compareVersion('0.9.0', '1.0.0', 'src-tauri/Cargo.toml')).toThrow(
      'src-tauri/Cargo.toml: ожидается 1.0.0, найдено 0.9.0',
    )
  })
})

describe('parseSections', () => {
  it('parses released and unreleased sections with dates', () => {
    const sections = parseSections(CHANGELOG)
    expect(sections.map((section) => section.version)).toEqual(['Unreleased', '1.0.0'])
    expect(sections[0].date).toBeNull()
    expect(sections[1].date).toBe('2026-12-02')
    expect(sections[1].body).toContain('- Первый релиз')
  })

  it('stops the last body before link definitions', () => {
    const sections = parseSections(CHANGELOG)
    expect(sections.at(-1)?.body).not.toContain('[Unreleased]:')
  })
})

describe('sectionHasNotes', () => {
  it('treats whitespace and empty sections as empty', () => {
    expect(sectionHasNotes(null)).toBe(false)
    expect(sectionHasNotes({ body: '   \n\n' })).toBe(false)
  })

  it('treats headings and list items as notes', () => {
    expect(sectionHasNotes({ body: '### Added\n\n- Функция' })).toBe(true)
  })
})

describe('extractSection', () => {
  it('returns the heading and body for the requested version', () => {
    const notes = extractSection(CHANGELOG, '1.0.0')
    expect(notes).toContain('## [1.0.0] - 2026-12-02')
    expect(notes).toContain('- Первый релиз')
    expect(notes).not.toContain('Новая функция')
  })

  it('fails when the version is missing or empty', () => {
    expect(() => extractSection(CHANGELOG, '2.0.0')).toThrow('нет секции [2.0.0]')
    expect(() => extractSection('## [2.0.0] - 2026-12-02\n\n', '2.0.0')).toThrow('пустая')
  })
})

describe('Cargo files', () => {
  const cargoToml = '[package]\r\nname = "rewind"\r\nversion = "0.3.0"\r\n\r\n[dependencies]\r\ntauri = "2"\r\n'
  const cargoLock = '[[package]]\r\nname = "other"\r\nversion = "1.0.0"\r\n\r\n[[package]]\r\nname = "rewind"\r\nversion = "0.3.0"\r\ndependencies = []\r\n'

  it('reads and replaces the package version in Cargo.toml', () => {
    expect(readCargoPackageVersion(cargoToml)).toBe('0.3.0')
    const updated = replaceCargoPackageVersion(cargoToml, '1.0.0')
    expect(updated).toContain('version = "1.0.0"')
    expect(updated).toContain('tauri = "2"')
    expect(updated).not.toContain('0.3.0')
  })

  it('reads and replaces the rewind block in Cargo.lock', () => {
    expect(readCargoLockVersion(cargoLock)).toBe('0.3.0')
    const updated = replaceCargoLockVersion(cargoLock, '1.0.0')
    expect(updated).toContain('name = "rewind"\r\nversion = "1.0.0"')
    expect(updated).toContain('name = "other"\r\nversion = "1.0.0"')
  })

  it('rejects files without the expected blocks', () => {
    expect(() => readCargoPackageVersion('[dependencies]\ntauri = "2"')).toThrow('[package]')
    expect(() => readCargoLockVersion('[[package]]\nname = "other"\nversion = "1.0.0"')).toThrow('rewind')
  })
})

describe('replaceTauriVersion', () => {
  it('replaces only the version value and keeps the formatting', () => {
    const config = '{\n  "productName": "Rewind",\n  "version": "0.3.0",\n  "bundle": { "targets": ["nsis", "msi"] }\n}\n'
    const updated = replaceTauriVersion(config, '1.0.0')
    expect(updated).toContain('"version": "1.0.0"')
    expect(updated).toContain('"targets": ["nsis", "msi"]')
    expect(updated).not.toContain('0.3.0')
  })

  it('rejects configs without a version', () => {
    expect(() => replaceTauriVersion('{ "productName": "Rewind" }', '1.0.0')).toThrow('version')
  })
})

describe('formatDate', () => {
  it('uses the local calendar date', () => {
    expect(formatDate(new Date(2026, 11, 8, 3, 30))).toBe('2026-12-08')
  })
})

describe('prepareChangelog', () => {
  it('renames Unreleased and inserts a fresh empty section', () => {
    const updated = prepareChangelog(CHANGELOG, '1.1.0', '2026-12-10')
    expect(updated).toContain('## [Unreleased]\n\n## [1.1.0] - 2026-12-10\n\n### Added')
    expect(updated).toContain('- Новая функция')
    expect(updated).toContain('## [1.0.0] - 2026-12-02')
    expect(updated.indexOf('## [Unreleased]')).toBeLessThan(updated.indexOf('## [1.1.0]'))
  })

  it('keeps CRLF style and a single blank line after the new heading', () => {
    const updated = prepareChangelog(CHANGELOG.replace(/\n/g, '\r\n'), '1.1.0', '2026-12-10')
    expect(updated).toContain('## [1.1.0] - 2026-12-10\r\n\r\n### Added')
    expect(updated).not.toContain('\r\n\r\n\r\n')
  })

  it('keeps an existing version section without duplicating it', () => {
    const updated = prepareChangelog(CHANGELOG, '1.0.0', '2026-12-10')
    expect(updated.match(/## \[1\.0\.0\]/g)).toHaveLength(1)
    expect(updated).toContain('## [Unreleased]')
  })

  it('fails when Unreleased is empty and the version does not exist', () => {
    expect(() =>
      prepareChangelog('## [Unreleased]\n\n## [1.0.0] - 2026-12-02\n\n- A\n', '1.1.0', '2026-12-10'),
    ).toThrow('Секция [Unreleased] пустая')
  })
})

describe('updateChangelogLinks', () => {
  it('points Unreleased to the new tag and adds its release link', () => {
    const updated = updateChangelogLinks(CHANGELOG, '1.1.0')
    expect(updated).toContain('[Unreleased]: https://github.com/qK1e/Rewind/compare/v1.1.0...HEAD')
    expect(updated).toContain('[1.1.0]: https://github.com/qK1e/Rewind/releases/tag/v1.1.0')
  })

  it('adds link definitions when they are missing', () => {
    const updated = updateChangelogLinks('# Changelog\n\n## [1.0.0] - 2026-12-02\n', '1.0.0')
    expect(updated).toContain('[Unreleased]: https://github.com/qK1e/Rewind/compare/v1.0.0...HEAD')
    expect(updated).toContain('[1.0.0]: https://github.com/qK1e/Rewind/releases/tag/v1.0.0')
  })
})
