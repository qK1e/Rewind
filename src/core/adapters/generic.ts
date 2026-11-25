import {
  asNotebookEditMode,
  asNumber,
  asOptionalString,
  asString,
  isRecord,
  SESSION_FORMAT_VERSION,
  type Session,
  type SessionEvent,
  type TextEdit,
  type TodoItem,
  type ToolCall,
  type ToolStatus,
} from '../model'

function coerceTodos(value: unknown): TodoItem[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((item) => ({
    content: asString(item.content),
    status: asString(item.status, 'pending'),
    priority: asOptionalString(item.priority),
  }))
}

function coerceEdits(value: unknown): TextEdit[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((edit) => ({
    oldString: asString(edit.oldString),
    newString: asString(edit.newString),
    replaceAll: edit.replaceAll === true,
  }))
}

function coerceTool(value: unknown): ToolCall {
  if (!isRecord(value)) return { name: 'other', rawTool: 'unknown', raw: value }

  switch (asString(value.name)) {
    case 'write_file':
      return { name: 'write_file', path: asString(value.path), content: asString(value.content) }
    case 'edit_file':
      return {
        name: 'edit_file',
        path: asString(value.path),
        oldString: asString(value.oldString),
        newString: asString(value.newString),
        replaceAll: value.replaceAll === true,
      }
    case 'multi_edit':
      return {
        name: 'multi_edit',
        path: asString(value.path),
        edits: coerceEdits(value.edits),
      }
    case 'notebook_edit':
      return {
        name: 'notebook_edit',
        path: asString(value.path),
        cellId: asOptionalString(value.cellId),
        cellType: asOptionalString(value.cellType),
        editMode: asNotebookEditMode(value.editMode),
        newSource: asOptionalString(value.newSource),
        oldSource: asOptionalString(value.oldSource),
      }
    case 'bash':
      return {
        name: 'bash',
        command: asString(value.command),
        workdir: asOptionalString(value.workdir),
      }
    case 'read_file':
      return {
        name: 'read_file',
        path: asString(value.path),
        content: asOptionalString(value.content),
      }
    case 'list_files':
      return { name: 'list_files', path: asString(value.path, '.') }
    case 'search':
      return {
        name: 'search',
        query: asString(value.query),
        path: asOptionalString(value.path),
        include: asOptionalString(value.include),
      }
    case 'todo':
      return { name: 'todo', todos: coerceTodos(value.todos) }
    default:
      return { name: 'other', rawTool: asString(value.rawTool, 'unknown'), raw: value }
  }
}

function coerceStatus(value: unknown): ToolStatus {
  if (value === 'error' || value === 'completed' || value === 'pending') return value
  return 'pending'
}

function coerceEvent(value: unknown, index: number): SessionEvent | null {
  if (!isRecord(value)) return null
  const kind = asString(value.kind)
  const id = asString(value.id, `event-${index}`)
  const ts = asNumber(value.ts, index)

  if (kind === 'user_message' || kind === 'assistant_message') {
    return { kind, id, ts, text: asString(value.text) }
  }

  if (kind === 'reasoning') {
    return { kind, id, ts, text: asString(value.text) }
  }

  if (kind === 'tool') {
    return {
      kind,
      id,
      ts,
      callId: asString(value.callId, id),
      tool: coerceTool(value.tool),
      status: coerceStatus(value.status),
      output: asOptionalString(value.output),
      isError: value.isError === true,
      durationMs: typeof value.durationMs === 'number' ? value.durationMs : undefined,
    }
  }

  return null
}

export function parseGenericSession(input: unknown, fallbackId = 'generic-session'): Session {
  const record = isRecord(input) ? input : {}
  const rawEvents = Array.isArray(input)
    ? input
    : Array.isArray(record.events)
      ? record.events
      : []

  const events = rawEvents
    .map((value, index) => coerceEvent(value, index))
    .filter((event): event is SessionEvent => event !== null)
    .sort((a, b) => a.ts - b.ts)

  const firstUser = events.find((event) => event.kind === 'user_message')
  const fallbackTitle =
    firstUser && firstUser.kind === 'user_message'
      ? firstUser.text.split('\n')[0].slice(0, 80)
      : 'Imported session'

  return {
    version: SESSION_FORMAT_VERSION,
    id: asString(record.id, fallbackId),
    source: 'generic',
    title: asString(record.title, fallbackTitle),
    directory: asOptionalString(record.directory),
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : events[0]?.ts,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : events.at(-1)?.ts,
    events,
  }
}

export function parseSessionText(text: string, fallbackId?: string): Session {
  return parseGenericSession(JSON.parse(text) as unknown, fallbackId)
}
