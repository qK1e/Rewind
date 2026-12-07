import { describe, expect, it } from 'vitest'
import {
  SHARE_BASE_URL_STORAGE_KEY,
  SHARE_UPLOAD_TOKEN_STORAGE_KEY,
  ShareConfigError,
  defaultShareBaseUrl,
  loadShareBaseUrl,
  loadShareUploadToken,
  normalizeShareBaseUrl,
  saveShareBaseUrl,
  saveShareUploadToken,
} from '../config'

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

describe('normalizeShareBaseUrl', () => {
  it('принимает https и localhost по http', () => {
    expect(normalizeShareBaseUrl('https://share.example.com/')).toBe(
      'https://share.example.com',
    )
    expect(normalizeShareBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080')
    expect(normalizeShareBaseUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(normalizeShareBaseUrl('https://share.example.com/base/')).toBe(
      'https://share.example.com/base',
    )
  })

  it('разрешает пустой адрес как «сервер не настроен»', () => {
    expect(normalizeShareBaseUrl('')).toBe('')
    expect(normalizeShareBaseUrl('   ')).toBe('')
  })

  it('запрещает не-http(s) и http вне localhost', () => {
    expect(() => normalizeShareBaseUrl('ftp://share.example')).toThrow(ShareConfigError)
    expect(() => normalizeShareBaseUrl('javascript:alert(1)')).toThrow(ShareConfigError)
    expect(() => normalizeShareBaseUrl('http://share.example')).toThrow(ShareConfigError)
    expect(() => normalizeShareBaseUrl('share.example')).toThrow(ShareConfigError)
  })

  it('запрещает логин и пароль в адресе', () => {
    expect(() => normalizeShareBaseUrl('https://user:pass@share.example')).toThrow(
      ShareConfigError,
    )
  })

  it('отбрасывает query и hash', () => {
    expect(normalizeShareBaseUrl('https://share.example?x=1#y')).toBe('https://share.example')
  })
})

describe('хранение настроек', () => {
  it('использует официальный сервер, пока переопределения нет', () => {
    const storage = new MemoryStorage()
    expect(defaultShareBaseUrl()).toBe('https://rewind.palych.site')
    expect(loadShareBaseUrl(storage)).toBe('https://rewind.palych.site')
  })

  it('переопределяет адрес из localStorage', () => {
    const storage = new MemoryStorage()

    saveShareBaseUrl('https://custom.example/', storage)
    expect(storage.getItem(SHARE_BASE_URL_STORAGE_KEY)).toBe('https://custom.example')
    expect(loadShareBaseUrl(storage)).toBe('https://custom.example')
  })

  it('игнорирует некорректное переопределение', () => {
    const storage = new MemoryStorage()
    storage.setItem(SHARE_BASE_URL_STORAGE_KEY, 'ftp://broken')
    expect(loadShareBaseUrl(storage)).toBe('https://rewind.palych.site')
  })

  it('удаляет переопределение при пустом адресе', () => {
    const storage = new MemoryStorage()
    saveShareBaseUrl('https://custom.example', storage)
    saveShareBaseUrl('', storage)
    expect(storage.getItem(SHARE_BASE_URL_STORAGE_KEY)).toBeNull()
  })

  it('хранит токен только в sessionStorage', () => {
    const local = new MemoryStorage()
    const session = new MemoryStorage()

    saveShareUploadToken('  secret  ', session)
    expect(loadShareUploadToken(session)).toBe('secret')
    expect(session.getItem(SHARE_UPLOAD_TOKEN_STORAGE_KEY)).toBe('secret')
    expect(local.getItem(SHARE_UPLOAD_TOKEN_STORAGE_KEY)).toBeNull()
    expect(local.length).toBe(0)
  })

  it('удаляет токен при пустом значении', () => {
    const session = new MemoryStorage()
    saveShareUploadToken('secret', session)
    saveShareUploadToken('', session)
    expect(loadShareUploadToken(session)).toBe('')
  })
})
