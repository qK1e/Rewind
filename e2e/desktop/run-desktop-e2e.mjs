import { spawnSync } from 'node:child_process'
import {
  detectDesktopEnvironment,
  formatSkipReport,
  repoRoot,
} from './environment.mjs'

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: true,
    env: process.env,
  })
  return result.status ?? 1
}

/**
 * Единая точка входа desktop-профиля:
 *   1. проверяет Windows, драйверы и Edge — до долгой сборки;
 *   2. собирает приложение `tauri build --debug --no-bundle`;
 *   3. запускает `wdio run wdio.desktop.conf.ts`.
 *
 * Если компонентов нет, печатает отчёт и выходит с кодом 0: это пропуск,
 * а не падение. Быстрый `npm run test:e2e` не меняется.
 */
function main() {
  const beforeBuild = detectDesktopEnvironment({ requireApp: false })
  if (!beforeBuild.ok) {
    process.stdout.write(`${formatSkipReport(beforeBuild)}\n`)
    return 0
  }

  process.stdout.write('\n[desktop-e2e] собираю приложение: tauri build --debug --no-bundle\n')
  const buildStatus = run('npx', ['--no-install', 'tauri', 'build', '--debug', '--no-bundle'])
  if (buildStatus !== 0) {
    process.stderr.write('[desktop-e2e] сборка приложения завершилась ошибкой\n')
    return buildStatus
  }

  const afterBuild = detectDesktopEnvironment({ requireApp: true })
  if (!afterBuild.ok) {
    process.stdout.write(`${formatSkipReport(afterBuild)}\n`)
    return 0
  }

  process.stdout.write('\n[desktop-e2e] запускаю wdio run wdio.desktop.conf.ts\n')
  return run('npx', ['--no-install', 'wdio', 'run', 'wdio.desktop.conf.ts'])
}

process.exit(main())
