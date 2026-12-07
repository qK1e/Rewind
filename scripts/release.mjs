#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()
const PACKAGE_PATH = resolve(ROOT, 'package.json')
const PACKAGE_LOCK_PATH = resolve(ROOT, 'package-lock.json')
const TAURI_CONFIG_PATH = resolve(ROOT, 'src-tauri/tauri.conf.json')
const CARGO_TOML_PATH = resolve(ROOT, 'src-tauri/Cargo.toml')
const CARGO_LOCK_PATH = resolve(ROOT, 'src-tauri/Cargo.lock')
const CHANGELOG_PATH = resolve(ROOT, 'CHANGELOG.md')
const NOTES_PATH = resolve(ROOT, 'release-notes.md')

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SECTION_PATTERN = /^##\s+\[([^\]]+)\](?:\s+-\s+(.+?))?\s*$/gm

function fail(message) {
  throw new Error(message)
}

function read(path) {
  return readFileSync(path, 'utf8')
}

function write(path, content) {
  writeFileSync(path, content)
}

function readJson(path) {
  return JSON.parse(read(path))
}

export function replaceTauriVersion(content, version) {
  const parsed = JSON.parse(content)
  if (typeof parsed.version !== 'string') fail('В src-tauri/tauri.conf.json нет version.')
  return content.replace(/^(\s*"version"\s*:\s*")[^"]+(")/m, `$1${version}$2`)
}

export function validateVersion(version) {
  if (!VERSION_PATTERN.test(version)) {
    fail(`Некорректная версия «${version}». Ожидается semver, например 1.0.0.`)
  }
  return version
}

export function compareVersion(actual, expected, source) {
  if (actual !== expected) {
    fail(`${source}: ожидается ${expected}, найдено ${actual}`)
  }
  return actual
}

export function parseSections(changelog) {
  const headings = [...changelog.matchAll(SECTION_PATTERN)]
  return headings.map((match, index) => {
    const bodyStart = match.index + match[0].length
    const bodyEnd = index + 1 < headings.length ? headings[index + 1].index : changelog.length
    const rawBody = changelog.slice(bodyStart, bodyEnd)
    const linkStart = rawBody.search(/^\[[^\]]+\]:\s+\S+/m)
    return {
      version: match[1],
      date: match[2]?.trim() ?? null,
      heading: match[0].trim(),
      body: (linkStart >= 0 ? rawBody.slice(0, linkStart) : rawBody).trim(),
    }
  })
}

export function sectionHasNotes(section) {
  if (!section) return false
  return section.body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => line.length > 0)
}

export function extractSection(changelog, version) {
  const section = parseSections(changelog).find((candidate) => candidate.version === version)
  if (!section) {
    fail(`В CHANGELOG.md нет секции [${version}].`)
  }
  if (!sectionHasNotes(section)) {
    fail(`Секция [${version}] в CHANGELOG.md пустая.`)
  }
  return `${section.heading}\n\n${section.body}\n`
}

export function readCargoPackageVersion(content) {
  const packageBlock = content.match(/^\[package\][\s\S]*?(?=^\[|$(?![\s\S]))/m)
  if (!packageBlock) fail('В src-tauri/Cargo.toml нет секции [package].')
  const version = packageBlock[0].match(/^version\s*=\s*"([^"]+)"/m)
  if (!version) fail('В секции [package] файла src-tauri/Cargo.toml нет version.')
  return version[1]
}

export function replaceCargoPackageVersion(content, version) {
  const packageBlock = content.match(/^\[package\][\s\S]*?(?=^\[|$(?![\s\S]))/m)
  if (!packageBlock) fail('В src-tauri/Cargo.toml нет секции [package].')
  const updated = packageBlock[0].replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`)
  return content.slice(0, packageBlock.index) + updated + content.slice(packageBlock.index + packageBlock[0].length)
}

export function readCargoLockVersion(content) {
  const block = content.match(/^\[\[package\]\]\r?\nname = "rewind"\r?\nversion = "([^"]+)"/m)
  if (!block) fail('В src-tauri/Cargo.lock нет пакета rewind.')
  return block[1]
}

export function replaceCargoLockVersion(content, version) {
  if (!/^\[\[package\]\]\r?\nname = "rewind"\r?\nversion = "[^"]+"/m.test(content)) {
    fail('В src-tauri/Cargo.lock нет пакета rewind.')
  }
  return content.replace(
    /^(\[\[package\]\]\r?\nname = "rewind"\r?\nversion = ")[^"]+(")/m,
    `$1${version}$2`,
  )
}

export function updateChangelogLinks(changelog, version) {
  const unreleasedLink = /^\[Unreleased\]:\s*(\S+?)(?:\.\.\.HEAD|\/HEAD)?\s*$/m
  let updated = changelog
  if (unreleasedLink.test(updated)) {
    updated = updated.replace(unreleasedLink, `[Unreleased]: https://github.com/qK1e/Rewind/compare/v${version}...HEAD`)
  } else {
    updated = `${updated.trimEnd()}\n\n[Unreleased]: https://github.com/qK1e/Rewind/compare/v${version}...HEAD\n`
  }
  if (!new RegExp(`^\\[${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]:`, 'm').test(updated)) {
    updated = `${updated.trimEnd()}\n[${version}]: https://github.com/qK1e/Rewind/releases/tag/v${version}\n`
  }
  return updated
}

export function formatDate(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function prepareChangelog(changelog, version, date) {
  if (!parseSections(changelog).some((section) => section.version === 'Unreleased')) {
    fail('В CHANGELOG.md нет секции [Unreleased].')
  }

  const eol = changelog.includes('\r\n') ? '\r\n' : '\n'
  let updated = changelog
  const existing = parseSections(updated).find((section) => section.version === version)
  if (!existing) {
    const unreleased = parseSections(updated).find((section) => section.version === 'Unreleased')
    if (!sectionHasNotes(unreleased)) {
      fail(`Секция [Unreleased] пустая: нечего выпускать как ${version}.`)
    }
    updated = updated.replace(
      /^##\s+\[Unreleased\][^\S\r\n]*(?:\r?\n[ \t]*)+/m,
      `## [Unreleased]${eol}${eol}## [${version}] - ${date}${eol}${eol}`,
    )
  } else if (!sectionHasNotes(existing)) {
    fail(`Секция [${version}] в CHANGELOG.md пустая.`)
  }

  return updateChangelogLinks(updated, version)
}

function tagVersionFromEnv() {
  const tag = process.env.GITHUB_REF_NAME
  if (tag && tag.startsWith('v')) return tag.slice(1)
  return null
}

export function collectVersions() {
  const pkg = readJson(PACKAGE_PATH)
  const lock = readJson(PACKAGE_LOCK_PATH)
  const tauri = readJson(TAURI_CONFIG_PATH)
  const cargoToml = read(CARGO_TOML_PATH)
  const cargoLock = read(CARGO_LOCK_PATH)
  return {
    package: pkg.version,
    packageLock: lock.version,
    packageLockRoot: lock.packages?.['']?.version,
    tauri: tauri.version,
    cargoToml: readCargoPackageVersion(cargoToml),
    cargoLock: readCargoLockVersion(cargoLock),
  }
}

function check(tag = tagVersionFromEnv()) {
  const versions = collectVersions()
  const expected = versions.package
  validateVersion(expected)
  const checks = [
    ['package-lock.json', versions.packageLock],
    ['package-lock.json (packages[""])', versions.packageLockRoot],
    ['src-tauri/tauri.conf.json', versions.tauri],
    ['src-tauri/Cargo.toml', versions.cargoToml],
    ['src-tauri/Cargo.lock', versions.cargoLock],
  ]
  for (const [source, actual] of checks) {
    if (actual === undefined) fail(`${source}: версия не найдена`)
    compareVersion(actual, expected, source)
  }
  if (tag && tag !== expected) {
    fail(`Тег v${tag} не совпадает с версией сборки ${expected}.`)
  }
  const changelog = read(CHANGELOG_PATH)
  const versionsInChangelog = parseSections(changelog).map((section) => section.version)
  if (!versionsInChangelog.includes('Unreleased')) {
    fail('В CHANGELOG.md нет секции [Unreleased].')
  }
  extractSection(changelog, expected)
  return { version: expected, tag }
}

function notes() {
  const { version } = check()
  const content = extractSection(read(CHANGELOG_PATH), version)
  write(NOTES_PATH, content)
  process.stdout.write(content)
  return { version, path: NOTES_PATH }
}

function prepare(requested) {
  if (!requested) fail('Укажите версию: npm run release:prepare -- 1.0.0')
  const version = validateVersion(requested)
  const date = formatDate(new Date())
  const nextChangelog = prepareChangelog(read(CHANGELOG_PATH), version, date)

  const npmArgs = ['version', version, '--no-git-tag-version', '--allow-same-version']
  const npm =
    process.platform === 'win32'
      ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'npm', ...npmArgs], {
          cwd: ROOT,
          stdio: 'inherit',
        })
      : spawnSync('npm', npmArgs, { cwd: ROOT, stdio: 'inherit' })
  if (npm.error) fail(`Не удалось запустить npm version: ${npm.error.message}`)
  if (npm.status !== 0) fail(`npm version завершился с кодом ${npm.status}.`)

  write(CHANGELOG_PATH, nextChangelog)
  write(TAURI_CONFIG_PATH, replaceTauriVersion(read(TAURI_CONFIG_PATH), version))

  write(CARGO_TOML_PATH, replaceCargoPackageVersion(read(CARGO_TOML_PATH), version))
  write(CARGO_LOCK_PATH, replaceCargoLockVersion(read(CARGO_LOCK_PATH), version))

  const result = check()
  process.stdout.write(`Версия ${result.version} подготовлена. Дальше: git add, commit, tag v${version}.\n`)
  return result
}

function help() {
  process.stdout.write(`Управление changelog и версией Rewind.

Использование:
  node scripts/release.mjs check             Проверить версии во всех файлах и секцию changelog
  node scripts/release.mjs notes             Извлечь заметки текущей версии в release-notes.md
  node scripts/release.mjs prepare <X.Y.Z>   Поднять версию и зафиксировать секцию changelog

npm-эквиваленты:
  npm run release:check
  npm run release:notes
  npm run release:prepare -- X.Y.Z

Переменная GITHUB_REF_NAME вида vX.Y.Z дополнительно проверяет совпадение тега.
`)
}

function main() {
  const [command, ...args] = process.argv.slice(2)
  try {
    if (!command || command === '--help' || command === '-h' || command === 'help') {
      help()
    } else if (command === 'check') {
      const result = check(args[0] ? args[0].replace(/^v/, '') : undefined)
      process.stdout.write(`Версия ${result.version} согласована, changelog заполнен.\n`)
    } else if (command === 'notes') {
      notes()
    } else if (command === 'prepare') {
      prepare(args[0])
    } else {
      fail(`Неизвестная команда «${command}». Запустите с --help.`)
    }
  } catch (error) {
    process.stderr.write(`Ошибка: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (import.meta.url === entry) main()
