import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DRIVER_HOST,
  DRIVER_PORT,
  artifactsDir,
  desktopAppEnv,
  detectDesktopEnvironment,
  formatSkipReport,
  resolveAppPath,
  startTauriDriver,
  stopTauriDriver,
} from './e2e/desktop/environment.mjs'

let driver = null
let tempRoot = null

/**
 * Desktop-профиль e2e: собранное Tauri-приложение через tauri-driver.
 * Сценарии — `e2e/desktop/**\/*.wdio.ts`; Playwright их не подхватывает,
 * потому что расширение не совпадает с его `testMatch`.
 */
export const config = {
  runner: 'local',
  hostname: DRIVER_HOST,
  port: DRIVER_PORT,
  path: '/',
  specs: ['./e2e/desktop/**/*.wdio.ts'],
  exclude: [],
  maxInstances: 1,
  capabilities: [
    {
      'tauri:options': {
        application: resolveAppPath(),
      },
    },
  ],
  logLevel: 'info',
  bail: 0,
  baseUrl: '',
  waitforTimeout: 20_000,
  connectionRetryTimeout: 120_000,
  connectionRetryCount: 1,
  framework: 'mocha',
  reporters: [['spec', { showPreface: false, realtimeReporting: true }]],
  mochaOpts: {
    ui: 'bdd',
    timeout: 180_000,
  },
  outputDir: artifactsDir,

  /**
   * Если компоненты недоступны, профиль честно пропускается с кодом 0 и
   * сообщением, чего не хватает. Быстрый `npm run test:e2e` не затрагивается.
   * `npm run test:e2e:desktop` проверяет окружение ещё до сборки приложения.
   */
  async onPrepare() {
    const environment = detectDesktopEnvironment()
    if (!environment.ok) {
      process.stdout.write(`${formatSkipReport(environment)}\n`)
      process.exit(0)
    }

    mkdirSync(artifactsDir, { recursive: true })
    tempRoot = mkdtempSync(join(tmpdir(), 'rewind-desktop-e2e-'))
    process.env.REWIND_DESKTOP_E2E_TEMP = tempRoot
    const appEnv = desktopAppEnv(tempRoot)
    Object.assign(process.env, appEnv)

    // node:sqlite импортируется лениво: на неподдерживаемом Node профиль
    // должен пропуститься с сообщением, а не упасть при загрузке конфига.
    const { prepareSkeleton } = await import('./e2e/desktop/fixtures/workspace.mjs')
    prepareSkeleton()

    driver = await startTauriDriver({
      driverPath: environment.tauriDriver,
      nativeDriverPath: environment.msEdgeDriver,
      appEnv,
    })
  },

  async onComplete() {
    stopTauriDriver(driver)
    driver = null
    if (!tempRoot) return

    const failed = existsSync(join(tempRoot, '.failed'))
    if (failed) {
      try {
        cpSync(tempRoot, join(artifactsDir, 'workspace'), { recursive: true, force: true })
      } catch (error) {
        // Артефакты best-effort: падение прогона важнее копирования.
        process.stderr.write(`не удалось сохранить фикстуры: ${error}\n`)
      }
    }
    rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    tempRoot = null
  },

  async afterTest(test, context, { error }) {
    if (!error || !tempRoot) return
    writeFileSync(join(tempRoot, '.failed'), `${test.title}: ${error.message}\n`)
    mkdirSync(artifactsDir, { recursive: true })
    try {
      const activeBrowser = globalThis.browser
      await activeBrowser?.saveScreenshot(
        join(artifactsDir, `failure-${Date.now()}.png`),
      )
    } catch {
      // tauri-driver может не поддерживать скриншоты; лог важнее.
    }
  },
}
