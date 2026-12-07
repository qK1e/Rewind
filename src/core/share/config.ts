export const SHARE_BASE_URL_STORAGE_KEY = 'rewind.share.baseUrl'
export const SHARE_UPLOAD_TOKEN_STORAGE_KEY = 'rewind.share.uploadToken'

export class ShareConfigError extends Error {}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  )
}

/**
 * Проверяет адрес share-сервиса: только http(s), http — только для localhost.
 * Пустая строка означает «сервер не настроен».
 */
export function normalizeShareBaseUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new ShareConfigError('Адрес сервера должен быть абсолютным URL')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ShareConfigError('Поддерживаются только адреса http и https')
  }
  if (url.protocol === 'http:' && !isLocalHostname(url.hostname)) {
    throw new ShareConfigError('http допустим только для localhost; используйте https')
  }
  if (url.username || url.password) {
    throw new ShareConfigError('Адрес сервера не должен содержать логин и пароль')
  }

  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/+$/, '')
}

function readEnvBaseUrl(): string {
  const raw = import.meta.env.VITE_SHARE_BASE_URL
  if (typeof raw !== 'string') return ''
  try {
    return normalizeShareBaseUrl(raw)
  } catch {
    return ''
  }
}

const OFFICIAL_SHARE_BASE_URL = 'https://rewind.palych.site'

const DEFAULT_BASE_URL = readEnvBaseUrl() || OFFICIAL_SHARE_BASE_URL

function readStorage(storage: Storage | null | undefined, key: string): string | null {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(storage: Storage | null | undefined, key: string, value: string | null): void {
  if (!storage) return
  try {
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, value)
  } catch {
    // Приватный режим может запрещать запись; настройка просто не сохранится.
  }
}

function browserStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage
  } catch {
    return null
  }
}

/** Адрес из localStorage, иначе значение сборки `VITE_SHARE_BASE_URL`. */
export function loadShareBaseUrl(storage: Storage | null = browserStorage('local')): string {
  const stored = readStorage(storage, SHARE_BASE_URL_STORAGE_KEY)
  if (stored !== null) {
    try {
      return normalizeShareBaseUrl(stored)
    } catch {
      // Некорректное переопределение игнорируется.
    }
  }
  return DEFAULT_BASE_URL
}

export function saveShareBaseUrl(
  value: string,
  storage: Storage | null = browserStorage('local'),
): string {
  const normalized = normalizeShareBaseUrl(value)
  writeStorage(storage, SHARE_BASE_URL_STORAGE_KEY, normalized || null)
  return normalized
}

/** Токен доступа живёт только в sessionStorage и не попадает в историю ссылок. */
export function loadShareUploadToken(
  storage: Storage | null = browserStorage('session'),
): string {
  return readStorage(storage, SHARE_UPLOAD_TOKEN_STORAGE_KEY) ?? ''
}

export function saveShareUploadToken(
  value: string,
  storage: Storage | null = browserStorage('session'),
): void {
  const token = value.trim()
  writeStorage(storage, SHARE_UPLOAD_TOKEN_STORAGE_KEY, token || null)
}

export function defaultShareBaseUrl(): string {
  return DEFAULT_BASE_URL
}

/**
 * Восстанавливает адрес API из выданной ссылки вида `<base>/s/<id>`,
 * чтобы отозвать ссылку после перезапуска приложения.
 */
export function shareBaseUrlFromLink(url: string): string {
  const marker = url.indexOf('/s/')
  if (marker > 0) return normalizeShareBaseUrl(url.slice(0, marker))
  return normalizeShareBaseUrl(new URL(url).origin)
}
