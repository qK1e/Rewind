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

async function publish(app: TestApp, ttlDays = 7): Promise<{ id: string; deleteToken: string }> {
  const response = await fetch(`${app.baseUrl}/api/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: DEMO_SESSION, ttlDays }),
  })
  return (await response.json()) as { id: string; deleteToken: string }
}

function addComment(
  app: TestApp,
  id: string,
  body: unknown = {
    text: 'Комментарий',
    target: { kind: 'step', eventId: 'e1' },
  },
) {
  return fetch(`${app.baseUrl}/api/shares/${id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('share comments API', () => {
  it('добавляет комментарий и отдаёт его в списке', async () => {
    const app = await start()
    const created = await publish(app)

    const empty = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({ comments: [] })

    const response = await addComment(app, created.id, {
      text: '  поправьте это  ',
      target: { kind: 'change', eventId: 'e1', path: 'src/a.ts' },
      author: 'Анна',
    })
    expect(response.status).toBe(201)
    const body = (await response.json()) as {
      comment: { id: string; text: string; target: unknown; author: string; createdAt: number }
    }
    expect(body.comment.id).toMatch(/^[A-Za-z0-9_-]{12}$/)
    expect(body.comment.text).toBe('поправьте это')
    expect(body.comment.target).toEqual({ kind: 'change', eventId: 'e1', path: 'src/a.ts' })
    expect(body.comment.author).toBe('Анна')
    expect(typeof body.comment.createdAt).toBe('number')

    const list = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    const listed = (await list.json()) as { comments: Array<{ id: string }> }
    expect(listed.comments).toHaveLength(1)
    expect(listed.comments[0].id).toBe(body.comment.id)
    expect(list.headers.get('cache-control')).toBe('no-store')
  })

  it('не меняет payload сессии при добавлении комментария', async () => {
    const app = await start()
    const created = await publish(app)
    await addComment(app, created.id)

    const session = await fetch(`${app.baseUrl}/api/shares/${created.id}`)
    expect(await session.json()).toEqual(DEMO_SESSION)
  })

  it('отклоняет некорректное тело и цель', async () => {
    const app = await start()
    const created = await publish(app)

    const empty = await addComment(app, created.id, { text: '   ', target: { kind: 'step', eventId: 'e1' } })
    expect(empty.status).toBe(400)
    expect(((await empty.json()) as any).error.code).toBe('invalid_payload')

    const badTarget = await addComment(app, created.id, { text: 'x', target: { kind: 'other', eventId: 'e1' } })
    expect(badTarget.status).toBe(400)

    const noTarget = await addComment(app, created.id, { text: 'x' })
    expect(noTarget.status).toBe(400)

    const broken = await addComment(app, created.id, '{not json')
    expect(broken.status).toBe(400)
    expect(((await broken.json()) as any).error.code).toBe('invalid_payload')

    const list = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    expect(((await list.json()) as any).comments).toEqual([])
  })

  it('ограничивает длину текста и число комментариев', async () => {
    const app = await start({ maxCommentLength: 5, maxCommentsPerShare: 1 })
    const created = await publish(app)

    const tooLong = await addComment(app, created.id, {
      text: 'слишком длинный',
      target: { kind: 'step', eventId: 'e1' },
    })
    expect(tooLong.status).toBe(400)
    expect(((await tooLong.json()) as any).error.code).toBe('invalid_payload')

    const short = { text: 'ок', target: { kind: 'step', eventId: 'e1' } }
    expect((await addComment(app, created.id, short)).status).toBe(201)
    const overLimit = await addComment(app, created.id, short)
    expect(overLimit.status).toBe(409)
    expect(((await overLimit.json()) as any).error.code).toBe('comment_limit')

    const list = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    expect(((await list.json()) as any).comments).toHaveLength(1)
  })

  it('отдаёт 404 и 410 без раскрытия данных', async () => {
    let clock = 1_000
    const app = await start({}, { now: () => clock })
    const unknown = await fetch(`${app.baseUrl}/api/shares/${'a'.repeat(22)}/comments`)
    expect(unknown.status).toBe(404)

    const created = await publish(app)
    clock += 7 * 24 * 60 * 60 * 1_000 + 1
    const read = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    expect(read.status).toBe(410)
    const add = await addComment(app, created.id)
    expect(add.status).toBe(410)
  })

  it('ограничивает частоту комментариев, не мешая чтению', async () => {
    const app = await start({ commentRateLimit: 1 })
    const created = await publish(app)

    expect((await addComment(app, created.id)).status).toBe(201)
    const limited = await addComment(app, created.id)
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as any).error.code).toBe('rate_limited')
    expect(limited.headers.get('retry-after')).toBeTruthy()

    expect((await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)).status).toBe(200)
  })

  it('принимает комментарий со страницы самой публикации', async () => {
    const app = await start()
    const created = await publish(app)

    const sameOrigin = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://share.test' },
      body: JSON.stringify({ text: 'ок', target: { kind: 'step', eventId: 'e1' } }),
    })
    expect(sameOrigin.status).toBe(201)

    const foreign = await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ text: 'ок', target: { kind: 'step', eventId: 'e1' } }),
    })
    expect(foreign.status).toBe(403)
  })

  it('удаляет комментарии вместе с публикацией', async () => {
    const app = await start()
    const created = await publish(app)
    await addComment(app, created.id)

    const revoke = await fetch(`${app.baseUrl}/api/shares/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${created.deleteToken}` },
    })
    expect(revoke.status).toBe(204)
    expect((await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)).status).toBe(404)
  })

  it('не пишет текст комментария в журнал', async () => {
    const app = await start()
    const created = await publish(app)
    await addComment(app, created.id, {
      text: 'СЕКРЕТ-КОММЕНТАРИЯ',
      target: { kind: 'step', eventId: 'e1' },
    })
    await fetch(`${app.baseUrl}/api/shares/${created.id}/comments`)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(JSON.stringify(app.logs)).not.toContain('СЕКРЕТ-КОММЕНТАРИЯ')
    expect(
      app.logs.some(
        (entry) => entry.path.endsWith('/comments') && entry.method === 'POST' && entry.status === 201,
      ),
    ).toBe(true)
  })
})
