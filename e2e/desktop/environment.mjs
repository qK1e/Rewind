import { createRequire } from 'node:module'
import { existsSync, mkdirSync, createWriteStream } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { connect } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))

export const repoRoot = resolve(here, '..', '..')
export const artifactsDir = join(repoRoot, 'e2e', 'desktop', '.artifacts')
export const isWindows = process.platform === 'win32'

export const DRIVER_HOST = '127.0.0.1'
export const DRIVER_PORT = 4444

function exeName(name) {
  return isWindows ? `${name}.exe` : name
}

function stripQuotes(value) {
  return value.replace(/^"|"$/g, '')
}

function findOnPath(names) {
  const directories = (process.env.PATH ?? '')
    .split(isWindows ? ';' : ':')
    .map(stripQuotes)
    .filter(Boolean)

  for (const directory of directories) {
    for (const name of names) {
      const candidate = join(directory, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return null
}

/** Путь к собранному desktop-приложению (`tauri build --debug --no-bundle`). */
export function resolveAppPath() {
  if (process.env.REWIND_DESKTOP_APP) {
    return resolve(process.env.REWIND_DESKTOP_APP)
  }
  return join(repoRoot, 'src-tauri', 'target', 'debug', exeName('rewind'))
}

export function resolveTauriDriver() {
  if (process.env.TAURI_DRIVER_PATH) {
    return resolve(process.env.TAURI_DRIVER_PATH)
  }
  return (
    firstExisting([join(homedir(), '.cargo', 'bin', exeName('tauri-driver'))]) ??
    findOnPath([exeName('tauri-driver'), 'tauri-driver'])
  )
}

/**
 * Нативный WebDriver. tauri-driver запускает именно исполняемый файл, поэтому
 * npm-обёртка `node_modules/.bin/msedgedriver` не подходит: берём бинарь,
 * который распаковывает пакет `msedgedriver`.
 */
export function resolveMsEdgeDriver() {
  for (const variable of ['MSEDGEDRIVER_PATH', 'EDGEWEBDRIVER']) {
    if (process.env[variable]) return resolve(process.env[variable])
  }

  const bundled = firstExisting([
    join(repoRoot, 'node_modules', 'msedgedriver', 'lib', 'msedgedriver', exeName('msedgedriver')),
    join(repoRoot, 'node_modules', '.bin', exeName('msedgedriver')),
  ])
  if (bundled) return bundled

  return findOnPath([exeName('msedgedriver'), 'msedgedriver'])
}

export function resolveEdge() {
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const localAppData = process.env.LOCALAPPDATA ?? ''

  return firstExisting([
    join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    localAppData && join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    findOnPath(['msedge.exe']),
  ])
}

function windowsProductVersion(path) {
  if (!isWindows) return null
  const script = `$ErrorActionPreference='Stop'; [System.Diagnostics.FileVersionInfo]::GetVersionInfo('${path.replace(/'/g, "''")}').ProductVersion`
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', windowsHide: true, timeout: 20_000 },
  )
  if (result.status !== 0) return null
  const version = (result.stdout ?? '').trim()
  return version || null
}

/**
 * Версия WebView2 Runtime. Именно с ней должен совпадать msedgedriver:
 * Edge-браузер может быть новее рантайма, который использует Tauri.
 */
function windowsWebView2Version() {
  if (!isWindows) return null
  const result = spawnSync(
    'reg',
    [
      'query',
      'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
      '/v',
      'pv',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 20_000 },
  )
  if (result.status !== 0) return null
  return /pv\s+REG_SZ\s+(\S+)/.exec(result.stdout ?? '')?.[1] ?? null
}

function driverVersion(path) {
  const result = spawnSync(path, ['--version'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
  })
  if (result.status !== 0) return null
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`
  return /(\d+\.\d+\.\d+\.\d+)/.exec(text)?.[1] ?? null
}

function majorOf(version) {
  if (!version) return null
  return version.split('.')[0]
}

export function hasNodeSqlite() {
  try {
    const sqlite = require('node:sqlite')
    return typeof sqlite.DatabaseSync === 'function'
  } catch {
    return false
  }
}

/**
 * Проверяет всё, без чего desktop-профиль не имеет смысла.
 * `requireApp: false` используется до сборки, чтобы не собирать приложение
 * на машине без драйверов.
 */
export function detectDesktopEnvironment({ requireApp = true } = {}) {
  const components = []
  const add = (name, ok, detail, hint) => components.push({ name, ok, detail, hint })

  add(
    'Windows 10/11',
    isWindows,
    isWindows ? `платформа ${process.platform}` : `платформа ${process.platform}`,
    'desktop-профиль запускает Tauri/WebView2 и поддерживается только на Windows.',
  )

  const git = findOnPath(['git.exe', 'git'])
  add(
    'git',
    git !== null,
    git ?? 'git не найден в PATH',
    'Установите git: он нужен фикстурам снапшотов и самому приложению.',
  )

  add(
    'Node.js с node:sqlite',
    hasNodeSqlite(),
    `Node ${process.versions.node}`,
    'Фикстуры создают SQLite через node:sqlite. Используйте Node 24+ или Node 22.5+ (при необходимости с --experimental-sqlite).',
  )

  const appPath = resolveAppPath()
  const appExists = existsSync(appPath)
  add(
    'Собранное приложение',
    !requireApp || appExists,
    appExists
      ? appPath
      : requireApp
        ? `${appPath} не найден`
        : 'будет собрано перед прогоном',
    'Соберите приложение: npm run tauri -- build --debug --no-bundle (это делает npm run test:e2e:desktop). Путь можно переопределить через REWIND_DESKTOP_APP.',
  )

  const tauriDriver = resolveTauriDriver()
  add(
    'tauri-driver',
    tauriDriver !== null,
    tauriDriver ?? 'tauri-driver не найден',
    'Установите драйвер: cargo install tauri-driver. Путь можно переопределить через TAURI_DRIVER_PATH.',
  )

  const edgePath = resolveEdge()
  add(
    'Microsoft Edge (WebView2)',
    edgePath !== null,
    edgePath ?? 'системный Microsoft Edge не найден',
    'Установите Microsoft Edge: desktop-профиль управляет WebView2 через msedgedriver.',
  )

  const webviewVersion = windowsWebView2Version()
  const msEdgeDriver = resolveMsEdgeDriver()
  const edgeVersion = edgePath ? windowsProductVersion(edgePath) : null
  const expectedVersion = webviewVersion ?? edgeVersion
  const nativeDriverVersion = msEdgeDriver ? driverVersion(msEdgeDriver) : null
  const versionMismatch =
    majorOf(expectedVersion) !== null &&
    majorOf(nativeDriverVersion) !== null &&
    majorOf(expectedVersion) !== majorOf(nativeDriverVersion)

  add(
    'msedgedriver',
    msEdgeDriver !== null && !versionMismatch,
    msEdgeDriver === null
      ? 'msedgedriver не найден'
      : versionMismatch
        ? `${msEdgeDriver} (${nativeDriverVersion}) не совпадает с WebView2 ${expectedVersion}`
        : `${msEdgeDriver}${nativeDriverVersion ? ` (${nativeDriverVersion})` : ''}`,
    versionMismatch && expectedVersion
      ? `Установите драйвер под WebView2 ${expectedVersion} и укажите MSEDGEDRIVER_PATH. Скачать: https://msedgedriver.microsoft.com/${expectedVersion}/edgedriver_win64.zip`
      : 'Установите npm-пакет msedgedriver (npm ci) или укажите MSEDGEDRIVER_PATH / EDGEWEBDRIVER.',
  )

  return {
    ok: components.every((component) => component.ok),
    components,
    appPath,
    tauriDriver,
    msEdgeDriver,
    edgePath,
    edgeVersion,
    webviewVersion,
    nativeDriverVersion,
  }
}

export function formatSkipReport(environment) {
  const lines = [
    '',
    'Desktop E2E пропущен: окружение не готово.',
    'Быстрый Playwright-профиль (npm run test:e2e) это не затрагивает.',
    '',
  ]
  for (const component of environment.components) {
    lines.push(`${component.ok ? '✓' : '✗'} ${component.name}: ${component.detail}`)
    if (!component.ok) lines.push(`    → ${component.hint}`)
  }
  lines.push('')
  return lines.join('\n')
}

/** Переменные, которые приложение наследует от tauri-driver. */
export function desktopAppEnv(tempRoot) {
  return {
    REWIND_OPENCODE_DB: join(tempRoot, 'opencode', 'opencode.db'),
    REWIND_OPENCODE_SNAPSHOT: join(tempRoot, 'opencode', 'snapshot'),
    REWIND_CODEX_HOME: join(tempRoot, 'codex'),
    REWIND_CODEX_ROOTS: join(tempRoot, 'codex'),
  }
}

function waitForPort(port, timeoutMs) {
  const started = Date.now()
  return new Promise((resolvePromise, rejectPromise) => {
    const attempt = () => {
      const socket = connect({ host: DRIVER_HOST, port })
      socket.once('connect', () => {
        socket.destroy()
        resolvePromise()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() - started >= timeoutMs) {
          rejectPromise(new Error(`tauri-driver не открыл ${DRIVER_HOST}:${port} за ${timeoutMs} мс`))
          return
        }
        setTimeout(attempt, 200)
      })
    }
    attempt()
  })
}

/**
 * Запускает tauri-driver на время прогона. Приложение наследует env процесса,
 * поэтому `appEnv` подмешивается в окружение драйвера.
 */
export async function startTauriDriver({ driverPath, nativeDriverPath, appEnv }) {
  mkdirSync(artifactsDir, { recursive: true })
  const logPath = join(artifactsDir, 'tauri-driver.log')
  const log = createWriteStream(logPath, { flags: 'w' })

  const child = spawn(
    driverPath,
    ['--port', String(DRIVER_PORT), '--native-driver', nativeDriverPath],
    {
      cwd: repoRoot,
      env: { ...process.env, ...appEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  )

  child.stdout.pipe(log)
  child.stderr.pipe(log)
  child.once('exit', (code, signal) => {
    log.write(`\ntauri-driver exited: code=${code} signal=${signal}\n`)
  })

  try {
    await waitForPort(DRIVER_PORT, 20_000)
  } catch (error) {
    child.kill()
    throw new Error(`${error.message}. Лог: ${logPath}`)
  }

  return { child, logPath, log }
}

export function stopTauriDriver(driver) {
  if (!driver) return
  const { child, log } = driver
  try {
    if (child.pid && isWindows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
    } else {
      child.kill()
    }
  } catch {
    // Процесс уже завершился.
  }
  log.end()
}
