import { afterEach, describe, expect, it } from 'vitest'
import { DEMO_SESSION, startTestServer, type TestApp } from './support.js'

const apps: TestApp[] = []

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()))
})

async function start(
  overrides: Parameters<typeof startTestServer>[0] = {},
  options: Parameters<typeof startTestServer>[1] = {},
): Promise<TestApp> {
  const app = await startTestServer(overrides, options)
  apps.push(app)
  return app
}

function publish(app: TestApp, body: unknown = { session: DEMO_SESSION, ttlDays: 7 }, origin?: string) {
  return fetch(`${app.baseUrl}/api/shares`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(origin ? { Origin: origin } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('share API', () => {
  it('публикует сессию и сразу отдаёт её по ссылке', async () => {
    const app = await start()
    const response = await publish(app)

    expect(response.status).toBe(201)
    const created = (await response.json()) as {
      id: string
      url: string
      expiresAt: string
      deleteToken: string
    }
    expect(created.id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(created.url).toBe(`http://share.test/s/${created.id}`)
    expect(created.deleteToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(new Date(created.expiresAt).getTime()).toBeGreaterThan(Date.now())

    const read = await fetch(`${app.baseUrl}/api/shares/${created.id}`)
    expect(read.status).toBe(200)
    expect(read.headers.get('x-share-expires-at')).toBe(created.expiresAt)
    expect(read.headers.get('cache-control')).toBe('no-store')
    expect(await read.json()).toEqual(DEMO_SESSION)
  })

  it('использует срок жизни из запроса', async () => {
    const app = await start()
    const before = Date.now()
    const response = await publish(app, { session: DEMO_SESSION, ttlDays: 30 })
    const created = (await response.json()) as { expiresAt: string }
    const ttlMs = new Date(created.expiresAt).getTime() - before

    expect(ttlMs).toBeGreaterThan(29 * 24 * 60 * 60 * 1_000)
    expect(ttlMs).toBeLessThan(31 * 24 * 60 * 60 * 1_000)
  })

  it('отдаёт 410 для истёкшей ссылки и не раскрывает данные', async () => {
    let clock = 1_000
    const app = await start({}, { now: () => clock })
    const response = await publish(app)
    const created = (await response.json()) as { id: string }

    clock += 7 * 24 * 60 * 60 * 1_000 + 1
    const read = await fetch(`${app.baseUrl}/api/shares/${created.id}`)

    expect(read.status).toBe(410)
    const body = (await read.json()) as { error: { code: string } }
    expect(body.error.code).toBe('expired')
    expect(JSON.stringify(body)).not.toContain('SECRET-MARKER')
  })

  it('отклоняет неподдерживаемую версию, срок и повреждённый JSON', async () => {
    const app = await start()

    const version = await publish(app, {
      session: { ...DEMO_SESSION, version: 2 },
      ttlDays: 7,
    })
    expect(version.status).toBe(400)
    expect(((await version.json()) as any).error.code).toBe('unsupported_version')

    const ttl = await publish(app, { session: DEMO_SESSION, ttlDays: 14 })
    expect(ttl.status).toBe(400)
    expect(((await ttl.json()) as any).error.code).toBe('invalid_ttl')

    const broken = await publish(app, '{not json')
    expect(broken.status).toBe(400)
    expect(((await broken.json()) as any).error.code).toBe('invalid_payload')

    const noEvents = await publish(app, { session: { version: 1 } })
    expect(noEvents.status).toBe(400)
    expect(((await noEvents.json()) as any).error.code).toBe('invalid_payload')
  })

  it('отдаёт 404 для неизвестной публикации', async () => {
    const app = await start()
    const response = await fetch(`${app.baseUrl}/api/shares/${'a'.repeat(22)}`)

    expect(response.status).toBe(404)
    expect(((await response.json()) as any).error.code).toBe('not_found')
  })

  it('отзывает публикацию только с корректным секретом', async () => {
    const app = await start()
    const created = (await (await publish(app)).json()) as { id: string; deleteToken: string }

    const wrong = await fetch(`${app.baseUrl}/api/shares/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${'x'.repeat(43)}` },
    })
    expect(wrong.status).toBe(401)
    expect((await fetch(`${app.baseUrl}/api/shares/${created.id}`)).status).toBe(200)

    const revoke = await fetch(`${app.baseUrl}/api/shares/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${created.deleteToken}` },
    })
    expect(revoke.status).toBe(204)
    expect((await fetch(`${app.baseUrl}/api/shares/${created.id}`)).status).toBe(404)
  })

  it('ограничивает размер тела', async () => {
    const app = await start({ maxBytes: 120 })
    const response = await publish(app, {
      session: { ...DEMO_SESSION, events: [{ kind: 'user_message', id: 'e', ts: 1, text: 'x'.repeat(500) }] },
      ttlDays: 7,
    })

    expect(response.status).toBe(413)
    expect(((await response.json()) as any).error.code).toBe('payload_too_large')
  })

  it('ограничивает частоту публикаций, не мешая чтению', async () => {
    const app = await start({ rateLimit: 2 })
    const first = (await (await publish(app)).json()) as { id: string }
    expect((await publish(app)).status).toBe(201)

    const limited = await publish(app)
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as any).error.code).toBe('rate_limited')
    expect(limited.headers.get('retry-after')).toBeTruthy()

    expect((await fetch(`${app.baseUrl}/api/shares/${first.id}`)).status).toBe(200)
  })

  it('требует токен публикации, но не токен для чтения', async () => {
    const app = await start({ uploadToken: 'upload-secret' })

    const denied = await publish(app)
    expect(denied.status).toBe(401)
    expect(((await denied.json()) as any).error.code).toBe('unauthorized')

    const wrong = await fetch(`${app.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
      body: JSON.stringify({ session: DEMO_SESSION, ttlDays: 7 }),
    })
    expect(wrong.status).toBe(401)

    const allowed = await fetch(`${app.baseUrl}/api/shares`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer upload-secret',
      },
      body: JSON.stringify({ session: DEMO_SESSION, ttlDays: 7 }),
    })
    expect(allowed.status).toBe(201)
    const created = (await allowed.json()) as { id: string }
    expect((await fetch(`${app.baseUrl}/api/shares/${created.id}`)).status).toBe(200)
  })

  it('разрешает CORS только настроенным источникам', async () => {
    const app = await start()

    const allowed = await fetch(`${app.baseUrl}/api/shares`, {
      method: 'OPTIONS',
      headers: { Origin: 'tauri://localhost', 'Access-Control-Request-Method': 'POST' },
    })
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get('access-control-allow-origin')).toBe('tauri://localhost')
    expect(allowed.headers.get('access-control-allow-methods')).toContain('DELETE')

    const denied = await fetch(`${app.baseUrl}/api/shares`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    })
    expect(denied.status).toBe(403)
    expect(denied.headers.get('access-control-allow-origin')).toBeNull()

    const foreignPublish = await publish(app, undefined, 'https://evil.example')
    expect(foreignPublish.status).toBe(403)
  })

  it('отдаёт конфигурацию и security-заголовки', async () => {
    const app = await start()
    const response = await fetch(`${app.baseUrl}/api/config`)

    expect(response.status).toBe(200)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    const config = (await response.json()) as { maxBytes: number; ttlDays: number[] }
    expect(config.maxBytes).toBe(1024 * 1024)
    expect(config.ttlDays).toEqual([7, 30])
  })

  it('не пишет содержимое сессии и секреты в журнал', async () => {
    const app = await start()
    const created = (await (await publish(app)).json()) as { id: string; deleteToken: string }
    await fetch(`${app.baseUrl}/api/shares/${created.id}`)
    await fetch(`${app.baseUrl}/api/shares/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${created.deleteToken}` },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const logText = JSON.stringify(app.logs)
    expect(logText).not.toContain('SECRET-MARKER')
    expect(logText).not.toContain(created.deleteToken)
    expect(app.logs.some((entry) => entry.method === 'POST' && entry.status === 201)).toBe(true)
  })

  it('отвечает на health-check', async () => {
    const app = await start()
    const response = await fetch(`${app.baseUrl}/healthz`)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })
})
