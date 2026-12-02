import changelogSource from '../../CHANGELOG.md?raw'

export interface ChangelogCategory {
  title: string
  items: string[]
}

export interface ChangelogEntry {
  version: string
  date: string | null
  categories: ChangelogCategory[]
  loose: string[]
}

const ENTRY_HEADING = /^##\s+\[([^\]]+)\](?:\s+-\s+(.+?))?\s*$/
const CATEGORY_HEADING = /^###\s+(.+?)\s*$/
const LIST_ITEM = /^[-*]\s+(.+)$/
const LINK_DEFINITION = /^\[[^\]]+\]:\s+\S+/

function parseVersion(version: string): { numbers: number[]; prerelease: string | null } {
  const [core, prerelease = null] = version.replace(/^v/, '').split('-', 2)
  const numbers = core.split('.').map((part) => {
    const value = Number.parseInt(part, 10)
    return Number.isFinite(value) ? value : 0
  })
  while (numbers.length < 3) numbers.push(0)
  return { numbers, prerelease }
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  for (let index = 0; index < 3; index += 1) {
    if (a.numbers[index] !== b.numbers[index]) return a.numbers[index] - b.numbers[index]
  }
  if (a.prerelease === b.prerelease) return 0
  if (a.prerelease === null) return 1
  if (b.prerelease === null) return -1
  return a.prerelease.localeCompare(b.prerelease)
}

function fallbackEntry(text: string): ChangelogEntry {
  return {
    version: '',
    date: null,
    categories: [],
    loose: text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  }
}

export function parseChangelog(source: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let current: ChangelogEntry | null = null
  let category: ChangelogCategory | null = null

  for (const line of source.split(/\r?\n/)) {
    const heading = line.match(ENTRY_HEADING)
    if (heading) {
      current = {
        version: heading[1],
        date: heading[2]?.trim() ?? null,
        categories: [],
        loose: [],
      }
      category = null
      entries.push(current)
      continue
    }

    if (!current) continue

    const categoryHeading = line.match(CATEGORY_HEADING)
    if (categoryHeading) {
      category = { title: categoryHeading[1], items: [] }
      current.categories.push(category)
      continue
    }

    const item = line.match(LIST_ITEM)
    if (item) {
      if (!category) {
        category = { title: 'Изменения', items: [] }
        current.categories.push(category)
      }
      category.items.push(item[1].trim())
      continue
    }

    const trimmed = line.trim()
    if (!trimmed || LINK_DEFINITION.test(trimmed)) continue
    current.loose.push(trimmed)
  }

  if (entries.length === 0 && source.trim()) return [fallbackEntry(source)]
  return entries
}

export function hasContent(entry: ChangelogEntry): boolean {
  return entry.loose.length > 0 || entry.categories.some((category) => category.items.length > 0)
}

/**
 * Секции changelog для версий выше `fromVersion` и не выше `toVersion`.
 * Если `fromVersion` нет, возвращается только `toVersion`: так первая
 * установка и обновление со старой сборки получают осмысленные заметки.
 */
export function entriesBetween(
  entries: ChangelogEntry[],
  fromVersion: string | null,
  toVersion: string,
): ChangelogEntry[] {
  return entries
    .filter((entry) => entry.version !== 'Unreleased' && hasContent(entry))
    .filter((entry) => compareVersions(entry.version, toVersion) <= 0)
    .filter((entry) =>
      fromVersion === null
        ? compareVersions(entry.version, toVersion) === 0
        : compareVersions(entry.version, fromVersion) > 0,
    )
    .sort((left, right) => compareVersions(right.version, left.version))
}

export function bundledChangelog(): ChangelogEntry[] {
  return parseChangelog(changelogSource)
}

export function entryForVersion(
  entries: ChangelogEntry[],
  version: string,
): ChangelogEntry | null {
  return entries.find((entry) => entry.version === version) ?? null
}
