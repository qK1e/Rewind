import { existsSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (!existsSync(path.join(root, 'share', 'dist', 'index.js'))) {
  run('npm', ['--prefix', 'share', 'run', 'build'])
}
if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  run('npm', ['run', 'build'])
}

const dataDir = path.join(root, '.e2e-share-data')
rmSync(dataDir, { recursive: true, force: true })

const sharePort = process.env.SHARE_PORT || '8088'
const e2eOrigin = process.env.SHARE_E2E_ORIGIN || 'http://127.0.0.1:1420'

process.env.SHARE_HOST = '127.0.0.1'
process.env.SHARE_PORT = sharePort
process.env.SHARE_PUBLIC_URL = `http://127.0.0.1:${sharePort}`
process.env.SHARE_STATIC_DIR = path.join(root, 'dist')
process.env.SHARE_DATA_DIR = dataDir
process.env.SHARE_ALLOWED_ORIGINS = [
  e2eOrigin,
  'http://localhost:1420',
  'http://tauri.localhost',
  'tauri://localhost',
].join(',')
process.env.SHARE_RATE_LIMIT = '1000'

await import('../share/dist/index.js')
