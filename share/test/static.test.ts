import { rm } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeStaticFixture, startTestServer, type TestApp } from './support.js'

let staticDir: string
let app: TestApp

beforeEach(async () => {
  staticDir = await makeStaticFixture()
  app = await startTestServer({}, { staticDir })
})

afterEach(async () => {
  await app.stop()
  await rm(staticDir, { recursive: true, force: true })
})

describe('статика и страница просмотра', () => {
  it('отдаёт index.html по /s/<id> с CSP и без кеша', async () => {
    const response = await fetch(`${app.baseUrl}/s/${'a'.repeat(22)}`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await response.text()).toContain('id="root"')
  })

  it('отклоняет неверный идентификатор вместо страницы просмотра', async () => {
    const response = await fetch(`${app.baseUrl}/s/not-a-valid-id`)

    expect(response.status).toBe(404)
    expect(await response.text()).toBe('Not found')
  })

  it('не отдаёт страницу просмотра на неизвестных маршрутах', async () => {
    const response = await fetch(`${app.baseUrl}/s/${'a'.repeat(22)}/extra`)

    expect(response.status).toBe(404)
    expect(await response.text()).not.toContain('id="root"')
  })

  it('отдаёт хешированные ассеты с долгим кешем', async () => {
    const response = await fetch(`${app.baseUrl}/assets/app.js`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/javascript')
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    )
    expect(await response.text()).toContain('rewind')
  })

  it('открывает корень приложения', async () => {
    const response = await fetch(`${app.baseUrl}/`)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('id="root"')
  })

  it('отдаёт 503, если фронтенд не собран', async () => {
    const missing = await startTestServer({}, { staticDir: `${staticDir}-missing` })
    try {
      const response = await fetch(`${missing.baseUrl}/s/${'a'.repeat(22)}`)
      expect(response.status).toBe(503)
    } finally {
      await missing.stop()
    }
  })
})
