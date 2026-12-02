import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/config.js'

describe('loadConfig', () => {
  it('подставляет значения по умолчанию', () => {
    const config = loadConfig({})
    expect(config.port).toBe(8080)
    expect(config.publicUrl).toBe('http://localhost:8080')
    expect(config.maxBytes).toBe(25 * 1024 * 1024)
    expect(config.defaultTtlDays).toBe(7)
    expect(config.trustProxy).toBe(false)
    expect(config.allowedOrigins).toContain('tauri://localhost')
  })

  it('читает переменные окружения', () => {
    const config = loadConfig({
      SHARE_PORT: '9000',
      SHARE_PUBLIC_URL: 'https://share.example.com/',
      SHARE_DATA_DIR: './var/shares',
      SHARE_UPLOAD_TOKEN: 'secret',
      SHARE_ALLOWED_ORIGINS: 'https://a.example, https://b.example',
      SHARE_MAX_BYTES: '1024',
      SHARE_DEFAULT_TTL_DAYS: '30',
      SHARE_RATE_LIMIT: '3',
      SHARE_TRUST_PROXY: 'true',
    })
    expect(config.port).toBe(9000)
    expect(config.publicUrl).toBe('https://share.example.com')
    expect(config.dataDir.endsWith('var\\shares') || config.dataDir.endsWith('var/shares')).toBe(
      true,
    )
    expect(config.uploadToken).toBe('secret')
    expect(config.allowedOrigins).toEqual(['https://a.example', 'https://b.example'])
    expect(config.maxBytes).toBe(1024)
    expect(config.defaultTtlDays).toBe(30)
    expect(config.rateLimit).toBe(3)
    expect(config.trustProxy).toBe(true)
  })

  it('отклоняет недопустимые значения', () => {
    expect(() => loadConfig({ SHARE_PUBLIC_URL: 'ftp://share' })).toThrow(ConfigError)
    expect(() => loadConfig({ SHARE_DEFAULT_TTL_DAYS: '14' })).toThrow(ConfigError)
    expect(() => loadConfig({ SHARE_MAX_BYTES: '0' })).toThrow(ConfigError)
    expect(() => loadConfig({ SHARE_PORT: '70000' })).toThrow(ConfigError)
    expect(() => loadConfig({ SHARE_TRUST_PROXY: 'maybe' })).toThrow(ConfigError)
  })
})
