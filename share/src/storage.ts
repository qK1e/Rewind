import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { isValidShareId } from './ids.js'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

/** Сколько истёкшая публикация остаётся на диске до фоновой очистки. */
export const EXPIRED_RETENTION_MS = 24 * 60 * 60 * 1_000

export interface ShareMeta {
  id: string
  createdAt: number
  expiresAt: number
  size: number
  title: string
  deleteTokenHash: string
}

export class ShareStore {
  readonly sharesDir: string
  readonly tmpDir: string

  constructor(readonly dataDir: string) {
    this.sharesDir = path.join(dataDir, 'shares')
    this.tmpDir = path.join(dataDir, 'tmp')
  }

  /** Создаёт каталоги и проверяет, что в них можно писать. */
  async init(): Promise<void> {
    await mkdir(this.sharesDir, { recursive: true })
    await mkdir(this.tmpDir, { recursive: true })
    const probe = path.join(this.tmpDir, `.probe-${randomBytes(6).toString('hex')}`)
    try {
      await writeFile(probe, 'ok')
    } finally {
      await rm(probe, { force: true })
    }
  }

  private payloadPath(id: string): string {
    return path.join(this.sharesDir, `${id}.json.gz`)
  }

  private metaPath(id: string): string {
    return path.join(this.sharesDir, `${id}.meta.json`)
  }

  private async writeAtomic(target: string, data: Buffer | string): Promise<void> {
    const tmp = path.join(this.tmpDir, `${path.basename(target)}-${randomBytes(6).toString('hex')}`)
    try {
      await writeFile(tmp, data)
      await rename(tmp, target)
    } catch (cause) {
      await rm(tmp, { force: true })
      throw cause
    }
  }

  /**
   * Сначала пишет payload, затем метаданные. Публикация видна только после
   * атомарного переименования метаданных, поэтому недописанная запись не
   * становится доступной.
   */
  async save(payload: string, meta: ShareMeta): Promise<void> {
    const compressed = await gzipAsync(Buffer.from(payload, 'utf8'))
    await this.writeAtomic(this.payloadPath(meta.id), compressed)
    try {
      await this.writeAtomic(this.metaPath(meta.id), JSON.stringify(meta))
    } catch (cause) {
      await rm(this.payloadPath(meta.id), { force: true })
      throw cause
    }
  }

  async readMeta(id: string): Promise<ShareMeta | null> {
    if (!isValidShareId(id)) return null
    let text: string
    try {
      text = await readFile(this.metaPath(id), 'utf8')
    } catch (cause) {
      if (isNotFound(cause)) return null
      throw cause
    }
    try {
      const parsed = JSON.parse(text) as unknown
      return parseMeta(parsed)
    } catch {
      return null
    }
  }

  async readPayload(id: string): Promise<string | null> {
    if (!isValidShareId(id)) return null
    let compressed: Buffer
    try {
      compressed = await readFile(this.payloadPath(id))
    } catch (cause) {
      if (isNotFound(cause)) return null
      throw cause
    }
    const payload = await gunzipAsync(compressed)
    return payload.toString('utf8')
  }

  /** Удаляет и payload, и метаданные. Возвращает true, если запись существовала. */
  async delete(id: string): Promise<boolean> {
    if (!isValidShareId(id)) return false
    const existed = (await this.readMeta(id)) !== null
    await Promise.all([
      rm(this.metaPath(id), { force: true }),
      rm(this.payloadPath(id), { force: true }),
    ])
    return existed
  }

  /** Удаляет публикации, истёкшие более `retentionMs` назад. */
  async sweep(now = Date.now(), retentionMs = EXPIRED_RETENTION_MS): Promise<number> {
    let names: string[]
    try {
      names = await readdir(this.sharesDir)
    } catch (cause) {
      if (isNotFound(cause)) return 0
      throw cause
    }

    let removed = 0
    for (const name of names) {
      if (!name.endsWith('.meta.json')) continue
      const id = name.slice(0, -'.meta.json'.length)
      const meta = await this.readMeta(id)
      if (!meta) {
        await unlink(path.join(this.sharesDir, name)).catch(() => undefined)
        continue
      }
      if (meta.expiresAt + retentionMs < now) {
        await this.delete(id)
        removed += 1
      }
    }
    return removed
  }
}

function isNotFound(cause: unknown): boolean {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    (cause as { code?: unknown }).code === 'ENOENT'
  )
}

function parseMeta(value: unknown): ShareMeta | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string') return null
  if (typeof record.createdAt !== 'number') return null
  if (typeof record.expiresAt !== 'number') return null
  if (typeof record.size !== 'number') return null
  if (typeof record.title !== 'string') return null
  if (typeof record.deleteTokenHash !== 'string') return null
  return {
    id: record.id,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    size: record.size,
    title: record.title,
    deleteTokenHash: record.deleteTokenHash,
  }
}
