import path from 'node:path'

export const SUPPORTED_TTL_DAYS = [7, 30] as const

export type SupportedTtlDays = (typeof SUPPORTED_TTL_DAYS)[number]

const DEFAULT_ALLOWED_ORIGINS = [
  'http://tauri.localhost',
  'tauri://localhost',
  'http://127.0.0.1:1420',
  'http://localhost:1420',
]

export interface ShareConfig {
  host: string
  port: number
  publicUrl: string
  dataDir: string
  staticDir: string
  uploadToken?: string
  allowedOrigins: string[]
  maxBytes: number
  defaultTtlDays: SupportedTtlDays
  rateLimit: number
  rateWindowMs: number
  commentRateLimit: number
  maxCommentLength: number
  maxCommentsPerShare: number
  trustProxy: boolean
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>

function readInt(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  if (!/^-?\d+$/.test(raw)) {
    throw new ConfigError(`${name} должен быть целым числом, получено "${raw}"`)
  }
  return Number.parseInt(raw, 10)
}

function readPositiveInt(env: Env, name: string, fallback: number): number {
  const value = readInt(env, name, fallback)
  if (value <= 0) {
    throw new ConfigError(`${name} должен быть больше нуля, получено ${value}`)
  }
  return value
}

function readBoolean(env: Env, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase()
  if (!raw) return fallback
  if (raw === '1' || raw === 'true' || raw === 'yes') return true
  if (raw === '0' || raw === 'false' || raw === 'no') return false
  throw new ConfigError(`${name} должен быть true или false, получено "${raw}"`)
}

function readPublicUrl(env: Env, port: number): string {
  const raw = env.SHARE_PUBLIC_URL?.trim() || `http://localhost:${port}`
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new ConfigError(`SHARE_PUBLIC_URL должен быть абсолютным URL, получено "${raw}"`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError('SHARE_PUBLIC_URL поддерживает только http и https')
  }
  return raw.replace(/\/+$/, '')
}

function readOrigins(env: Env): string[] {
  const raw = env.SHARE_ALLOWED_ORIGINS?.trim()
  if (!raw) return [...DEFAULT_ALLOWED_ORIGINS]
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

/** Читает конфигурацию из переменных окружения и проверяет её на старте. */
export function loadConfig(env: Env = process.env): ShareConfig {
  const port = readInt(env, 'SHARE_PORT', 8080)
  if (port < 1 || port > 65_535) {
    throw new ConfigError(`SHARE_PORT вне диапазона 1..65535: ${port}`)
  }

  const defaultTtlDays = readInt(
    env,
    'SHARE_DEFAULT_TTL_DAYS',
    SUPPORTED_TTL_DAYS[0],
  )
  if (!SUPPORTED_TTL_DAYS.includes(defaultTtlDays as SupportedTtlDays)) {
    throw new ConfigError(
      `SHARE_DEFAULT_TTL_DAYS поддерживает только ${SUPPORTED_TTL_DAYS.join(' и ')}`,
    )
  }

  return {
    host: env.SHARE_HOST?.trim() || '0.0.0.0',
    port,
    publicUrl: readPublicUrl(env, port),
    dataDir: path.resolve(env.SHARE_DATA_DIR?.trim() || './data'),
    staticDir: path.resolve(env.SHARE_STATIC_DIR?.trim() || '../dist'),
    uploadToken: env.SHARE_UPLOAD_TOKEN?.trim() || undefined,
    allowedOrigins: readOrigins(env),
    maxBytes: readPositiveInt(env, 'SHARE_MAX_BYTES', 25 * 1024 * 1024),
    defaultTtlDays: defaultTtlDays as SupportedTtlDays,
    rateLimit: readPositiveInt(env, 'SHARE_RATE_LIMIT', 10),
    rateWindowMs: readPositiveInt(env, 'SHARE_RATE_WINDOW_SECONDS', 600) * 1_000,
    commentRateLimit: readPositiveInt(env, 'SHARE_COMMENT_RATE_LIMIT', 30),
    maxCommentLength: readPositiveInt(env, 'SHARE_MAX_COMMENT_LENGTH', 2000),
    maxCommentsPerShare: readPositiveInt(env, 'SHARE_MAX_COMMENTS_PER_SHARE', 500),
    trustProxy: readBoolean(env, 'SHARE_TRUST_PROXY', false),
  }
}
