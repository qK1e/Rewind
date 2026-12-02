import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { generateDeleteToken, generateShareId, hashDeleteToken } from '../src/ids.js'
import { EXPIRED_RETENTION_MS, ShareStore, type ShareMeta } from '../src/storage.js'

let dataDir: string
let store: ShareStore

function meta(overrides: Partial<ShareMeta> = {}): ShareMeta {
  return {
    id: generateShareId(),
    createdAt: 1_000,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1_000,
    size: 10,
    title: 'Demo',
    deleteTokenHash: hashDeleteToken(generateDeleteToken()),
    ...overrides,
  }
}

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'rewind-share-store-'))
  store = new ShareStore(dataDir)
  await store.init()
})

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true })
})

describe('ShareStore', () => {
  it('создаёт каталоги данных при инициализации', async () => {
    const entries = await readdir(dataDir)
    expect(entries).toContain('shares')
    expect(entries).toContain('tmp')
  })

  it('сохраняет и читает payload и метаданные', async () => {
    const record = meta()
    await store.save('{"version":1,"events":[]}', record)

    expect(await store.readMeta(record.id)).toEqual(record)
    expect(await store.readPayload(record.id)).toBe('{"version":1,"events":[]}')
  })

  it('не хранит секрет отзыва в открытом виде', async () => {
    const record = meta()
    const token = generateDeleteToken()
    record.deleteTokenHash = hashDeleteToken(token)
    await store.save('{}', record)

    const text = await readFile(path.join(store.sharesDir, `${record.id}.meta.json`), 'utf8')
    expect(text).not.toContain(token)
    expect(text).toContain(record.deleteTokenHash)
  })

  it('не открывает недописанную публикацию из tmp', async () => {
    const record = meta()
    await writeFile(path.join(store.tmpDir, `${record.id}.json.gz-abc123`), 'partial')
    await writeFile(path.join(store.tmpDir, `${record.id}.meta.json-abc123`), 'partial')

    expect(await store.readMeta(record.id)).toBeNull()
    expect(await store.readPayload(record.id)).toBeNull()
  })

  it('удаляет оба файла публикации', async () => {
    const record = meta()
    await store.save('{}', record)

    expect(await store.delete(record.id)).toBe(true)
    expect(await store.readMeta(record.id)).toBeNull()
    expect(await store.readPayload(record.id)).toBeNull()
    expect(await readdir(store.sharesDir)).toEqual([])
  })

  it('фоновая очистка удаляет только давно истёкшие записи', async () => {
    const now = Date.now()
    const expired = meta({ expiresAt: now - EXPIRED_RETENTION_MS - 1 })
    const fresh = meta({ expiresAt: now + 60_000 })
    await store.save('{}', expired)
    await store.save('{}', fresh)

    expect(await store.sweep(now)).toBe(1)
    expect(await store.readMeta(expired.id)).toBeNull()
    expect(await store.readMeta(fresh.id)).not.toBeNull()
  })

  it('не принимает идентификаторы вне формата', async () => {
    expect(await store.readMeta('../secret')).toBeNull()
    expect(await store.readPayload('../secret')).toBeNull()
    expect(await store.delete('short')).toBe(false)
  })
})
