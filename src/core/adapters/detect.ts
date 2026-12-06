import { isRecord, type SessionSource } from '../model'

/** Источники, которые можно открыть из файла; opencode читается из своей базы. */
export type DetectedSessionSource = Exclude<SessionSource, 'opencode'>

export const SESSION_FILE_EXTENSIONS = ['json', 'jsonl', 'ndjson'] as const

/** Сколько первых непустых строк достаточно, чтобы определить формат лога. */
const SNIFF_LINE_LIMIT = 200

const CODEX_RECORD_TYPES = new Set([
  'session_meta',
  'response_item',
  'event_msg',
  'turn_context',
  'compacted',
])

const CLAUDE_RECORD_TYPES = new Set(['user', 'assistant', 'summary', 'system'])

export class SessionFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionFileError'
  }
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] ?? path
}

export function sessionFileExtension(fileName: string): string {
  const name = baseName(fileName).toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1) : ''
}

export function isSupportedSessionFile(fileName: string): boolean {
  return (SESSION_FILE_EXTENSIONS as readonly string[]).includes(
    sessionFileExtension(fileName),
  )
}

function damagedFileError(): SessionFileError {
  return new SessionFileError(
    'Не удалось открыть файл: не найдена ни одна корректная JSON-запись. Файл повреждён или имеет неподдерживаемый формат.',
  )
}

function unknownFormatError(): SessionFileError {
  return new SessionFileError(
    'Не удалось открыть файл: формат не распознан. Поддерживаются rollout Codex, транскрипт Claude Code и JSON session.v1.',
  )
}

function parseLineRecords(text: string): unknown[] {
  const records: unknown[] = []
  for (const line of text.split(/\r?\n/)) {
    if (records.length >= SNIFF_LINE_LIMIT) break
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      records.push(JSON.parse(trimmed))
    } catch {
      // Повреждённые строки пропускаем: адаптеры источников делают так же.
    }
  }
  return records
}

function isGenericDocument(value: unknown): boolean {
  if (Array.isArray(value)) return true
  return isRecord(value) && Array.isArray(value.events)
}

function isCodexRecord(record: unknown): boolean {
  if (!isRecord(record)) return false
  const type = record.type
  if (typeof type !== 'string' || !CODEX_RECORD_TYPES.has(type)) return false
  return isRecord(record.payload) || type === 'session_meta'
}

function isClaudeRecord(record: unknown): boolean {
  if (!isRecord(record)) return false
  const type = record.type
  if (
    typeof type === 'string' &&
    CLAUDE_RECORD_TYPES.has(type) &&
    isRecord(record.message)
  ) {
    return true
  }
  if (typeof record.sessionId === 'string') return true
  return typeof record.uuid === 'string' && typeof record.parentUuid === 'string'
}

function detectByRecords(records: unknown[]): DetectedSessionSource | null {
  if (records.some(isCodexRecord)) return 'codex'
  if (records.some(isClaudeRecord)) return 'claude'
  return null
}

/**
 * Определяет формат файла сессии по расширению и структуре первых записей.
 * Бросает `SessionFileError` с понятным пользователю сообщением, если файл
 * не поддерживается или не содержит распознаваемых записей.
 */
export function detectSessionFormat(fileName: string, text: string): DetectedSessionSource {
  if (!isSupportedSessionFile(fileName)) {
    throw new SessionFileError(
      'Не удалось открыть файл: поддерживаются только .json, .jsonl и .ndjson.',
    )
  }

  const trimmed = text.trim()
  if (!trimmed) throw damagedFileError()

  let whole: unknown
  let wholeParsed = false
  try {
    whole = JSON.parse(trimmed)
    wholeParsed = true
  } catch {
    wholeParsed = false
  }

  if (wholeParsed && isGenericDocument(whole)) return 'generic'

  const records = wholeParsed ? (Array.isArray(whole) ? whole : [whole]) : parseLineRecords(text)
  if (records.length === 0) throw damagedFileError()

  const detected = detectByRecords(records)
  if (detected) return detected

  throw unknownFormatError()
}
