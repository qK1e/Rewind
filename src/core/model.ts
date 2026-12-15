export const SESSION_FORMAT_VERSION = 1 as const

export type SessionSource = 'opencode' | 'codex' | 'claude' | 'generic'

export interface SessionOrigin {
  platform: 'windows' | 'wsl'
  distro?: string
}

export interface SessionAgent {
  threadId: string
  parentThreadId?: string
  depth?: number
  path?: string
  nickname?: string
  role?: string
}

/**
 * Модель, которой выполнялась сессия. Идентификатор хранится в формате
 * источника (например, `deepseek/deepseek-v4.1-flash`), провайдер — как его
 * называет источник (например, `openrouter`). Поля необязательны: источник
 * может не сообщать модель, и тогда `model` отсутствует.
 */
export interface SessionModel {
  id: string
  provider?: string
}

/**
 * Смена модели по ходу сессии: `model` использована начиная с `ts`. Хранится
 * отдельно от событий и нужна только для показа метки в ленте «Диалог».
 */
export interface SessionModelSwitch {
  ts: number
  model: SessionModel
}

/**
 * Расход сессии или отдельного хода. Все поля необязательны: источник может
 * сообщать только часть значений (например, токены без стоимости), а пустой
 * расход не создаётся вовсе. `cost` хранится в единицах провайдера, не в валюте.
 */
export interface SessionUsage {
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  cost?: number
}

export interface SessionMeta {
  id: string
  source: SessionSource
  title: string
  directory?: string
  createdAt?: number
  updatedAt?: number
  origin?: SessionOrigin
  threadId?: string
  threadSource?: string
  agent?: SessionAgent
  model?: SessionModel
  /** Все различные модели сессии в порядке первого использования (при двух и более). */
  models?: SessionModel[]
  /** Позиции переключений модели для метки в ленте. */
  modelSwitches?: SessionModelSwitch[]
  /** Итоговый расход сессии, если источник его сообщает. */
  usage?: SessionUsage
  /** Активная длительность сессии в миллисекундах, если известна. */
  durationMs?: number
}

export type FileDeltaKind = 'create' | 'modify' | 'delete'

export interface FileDelta {
  path: string
  kind: FileDeltaKind
  before: string | null
  after: string | null
  binary?: boolean
}

export interface FsDelta {
  eventId: string
  files: FileDelta[]
}

/** Признак того, что реконструкция ФС недоступна, но сессия загружена. */
export interface SessionReconstruction {
  status: 'unavailable'
  reason?: string
}

export type NoteTarget =
  | { kind: 'step'; eventId: string }
  | { kind: 'change'; eventId: string; path: string }

/** Пользовательская заметка к шагу или изменению файла внутри шага. */
export interface Note {
  id: string
  target: NoteTarget
  text: string
  createdAt: number
  updatedAt: number
}

/**
 * Комментарий получателя к опубликованной сессии. Отдельная сущность от
 * `Note`: не хранится локально, не входит в payload сессии и не имеет
 * локального идентификатора и времени обновления.
 */
export interface Comment {
  id: string
  target: NoteTarget
  text: string
  createdAt: number
  author?: string
}

export interface Session extends SessionMeta {
  version: typeof SESSION_FORMAT_VERSION
  events: SessionEvent[]
  fsDeltas?: FsDelta[]
  reconstruction?: SessionReconstruction
  notes?: Note[]
}

interface EventBase {
  id: string
  ts: number
  agent?: SessionAgent
  /** Расход хода, приложенный к событию, если источник его сообщает. */
  usage?: SessionUsage
}

export interface MessageEvent extends EventBase {
  kind: 'user_message' | 'assistant_message'
  text: string
}

export interface ReasoningEvent extends EventBase {
  kind: 'reasoning'
  text: string
}

export type ToolStatus = 'pending' | 'completed' | 'error'

export interface ToolPatch {
  path: string
  diff: string
  kind?: FileDeltaKind
  movePath?: string
  content?: string
}

export interface ToolEvent extends EventBase {
  kind: 'tool'
  callId: string
  tool: ToolCall
  status: ToolStatus
  output?: string
  patch?: string
  patchChanges?: ToolPatch[]
  isError?: boolean
  durationMs?: number
}

export type SessionEvent = MessageEvent | ReasoningEvent | ToolEvent

export interface TodoItem {
  content: string
  status: string
  priority?: string
}

export interface TextEdit {
  oldString: string
  newString: string
  replaceAll: boolean
}

export type NotebookEditMode = 'replace' | 'insert' | 'delete'

export type ToolCall =
  | { name: 'write_file'; path: string; content: string }
  | { name: 'edit_file'; path: string; oldString: string; newString: string; replaceAll: boolean }
  | { name: 'multi_edit'; path: string; edits: TextEdit[] }
  | {
      name: 'notebook_edit'
      path: string
      cellId?: string
      cellType?: string
      editMode: NotebookEditMode
      newSource?: string
      oldSource?: string
    }
  | { name: 'bash'; command: string; workdir?: string }
  | { name: 'read_file'; path: string; content?: string }
  | { name: 'list_files'; path: string }
  | { name: 'search'; query: string; path?: string; include?: string }
  | { name: 'todo'; todos: TodoItem[] }
  | { name: 'other'; rawTool: string; raw: unknown }

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/** Читает модель сессии из нормализованного `session.v1` (импорт и экспорт). */
export function asSessionModel(value: unknown): SessionModel | undefined {
  if (!isRecord(value)) return undefined
  const id = asOptionalString(value.id)
  if (!id) return undefined
  const provider = asOptionalString(value.provider)
  return provider ? { id, provider } : { id }
}

/** Ключ модели для дедупликации по паре `provider` + `id`. */
export function modelKey(model: SessionModel): string {
  return `${model.provider ?? ''}\u0000${model.id}`
}

/** Читает список различных моделей; пустой и одномодельный список отбрасываются. */
export function asSessionModels(value: unknown): SessionModel[] | undefined {
  if (!Array.isArray(value)) return undefined
  const models: SessionModel[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const model = asSessionModel(entry)
    if (!model) continue
    const key = modelKey(model)
    if (seen.has(key)) continue
    seen.add(key)
    models.push(model)
  }
  return models.length >= 2 ? models : undefined
}

/** Читает позиции переключений модели из нормализованного `session.v1`. */
export function asSessionModelSwitches(value: unknown): SessionModelSwitch[] | undefined {
  if (!Array.isArray(value)) return undefined
  const switches: SessionModelSwitch[] = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    const ts = entry.ts
    const model = asSessionModel(entry.model)
    if (typeof ts !== 'number' || !Number.isFinite(ts) || !model) continue
    switches.push({ ts, model })
  }
  return switches.length > 0 ? switches : undefined
}

/** Модель хода и время, когда она впервые использована в этом ходе. */
export interface SessionModelEntry {
  ts: number
  model: SessionModel
}

/**
 * Собирает модель сессии из ходов в порядке появления: последнюю использованную
 * (`model`), все различные (`models`, при двух и более) и позиции смен после
 * исходной модели (`modelSwitches`). Вариант модели не учитывается.
 */
export function collectSessionModels(entries: ReadonlyArray<SessionModelEntry>): {
  model?: SessionModel
  models?: SessionModel[]
  modelSwitches?: SessionModelSwitch[]
} {
  const models: SessionModel[] = []
  const seen = new Set<string>()
  const switches: SessionModelSwitch[] = []
  let last: SessionModel | undefined

  for (const entry of entries) {
    const key = modelKey(entry.model)
    if (!seen.has(key)) {
      seen.add(key)
      models.push(entry.model)
    }
    if (last && modelKey(last) !== key) switches.push({ ts: entry.ts, model: entry.model })
    last = entry.model
  }

  return {
    model: last,
    models: models.length >= 2 ? models : undefined,
    modelSwitches: switches.length > 0 ? switches : undefined,
  }
}

const USAGE_KEYS = [
  'inputTokens',
  'outputTokens',
  'reasoningTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cost',
] as const

/**
 * Читает расход из нормализованного `session.v1` или из поля источника.
 * Возвращает `undefined`, если ни одного числового значения нет, чтобы не
 * создавать пустой расход.
 */
export function asSessionUsage(value: unknown): SessionUsage | undefined {
  if (!isRecord(value)) return undefined
  const usage: SessionUsage = {}
  let hasValue = false
  for (const key of USAGE_KEYS) {
    const raw = value[key]
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      usage[key] = raw
      hasValue = true
    }
  }
  return hasValue ? usage : undefined
}

/** Истина, если в расходе есть хотя бы одно ненулевое значение. */
export function usageHasValues(usage: SessionUsage | undefined): boolean {
  if (!usage) return false
  return USAGE_KEYS.some((key) => {
    const value = usage[key]
    return typeof value === 'number' && value !== 0
  })
}

export function asNotebookEditMode(value: unknown): NotebookEditMode {
  return value === 'insert' || value === 'delete' ? value : 'replace'
}

export function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function eventText(event: SessionEvent): string {
  switch (event.kind) {
    case 'user_message':
    case 'assistant_message':
    case 'reasoning':
      return event.text
    case 'tool': {
      const tool = event.tool
      switch (tool.name) {
        case 'write_file':
          return tool.content
        case 'edit_file':
          return `${tool.oldString}\n${tool.newString}`
        case 'multi_edit':
          return tool.edits.map((edit) => `${edit.oldString}\n${edit.newString}`).join('\n')
        case 'notebook_edit':
          return [tool.oldSource ?? '', tool.newSource ?? ''].join('\n')
        case 'bash':
          return `${tool.command}\n${event.output ?? ''}`
        case 'search':
          return tool.query
        case 'todo':
          return tool.todos.map((item) => item.content).join('\n')
        default:
          return event.output ?? ''
      }
    }
  }
}
