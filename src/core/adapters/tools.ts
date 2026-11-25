import {
  asNotebookEditMode,
  asOptionalString,
  asString,
  isRecord,
  type TextEdit,
  type TodoItem,
  type ToolCall,
} from '../model'

function pick(input: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (input[key] !== undefined) return input[key]
  }
  return undefined
}

function pickString(input: Record<string, unknown>, ...keys: string[]): string | undefined {
  return asOptionalString(pick(input, ...keys))
}

function parseTodos(value: unknown): TodoItem[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((item) => ({
    content: asString(item.content),
    status: asString(item.status, 'pending'),
    priority: asOptionalString(item.priority),
  }))
}

function parseEdits(value: unknown): TextEdit[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((edit) => ({
    oldString: asString(pick(edit, 'oldString', 'old_string', 'oldText', 'old_text')),
    newString: asString(pick(edit, 'newString', 'new_string', 'newText', 'new_text')),
    replaceAll: pick(edit, 'replaceAll', 'replace_all') === true,
  }))
}

export function mapTool(name: string, rawInput: unknown): ToolCall {
  const input = isRecord(rawInput) ? rawInput : {}
  const tool = name.toLowerCase()

  if (tool === 'write' || tool === 'write_file' || tool === 'create_file') {
    return {
      name: 'write_file',
      path: asString(pick(input, 'filePath', 'file_path', 'path')),
      content: asString(pick(input, 'content', 'text')),
    }
  }

  if (tool === 'edit' || tool === 'edit_file' || tool === 'str_replace') {
    return {
      name: 'edit_file',
      path: asString(pick(input, 'filePath', 'file_path', 'path')),
      oldString: asString(pick(input, 'oldString', 'old_string', 'oldText', 'old_text')),
      newString: asString(pick(input, 'newString', 'new_string', 'newText', 'new_text')),
      replaceAll: pick(input, 'replaceAll', 'replace_all') === true,
    }
  }

  if (tool === 'multiedit' || tool === 'multi_edit' || tool === 'multi-edit') {
    return {
      name: 'multi_edit',
      path: asString(pick(input, 'filePath', 'file_path', 'path')),
      edits: parseEdits(pick(input, 'edits')),
    }
  }

  if (tool === 'notebookedit' || tool === 'notebook_edit') {
    return {
      name: 'notebook_edit',
      path: asString(pick(input, 'notebook_path', 'notebookPath', 'path', 'filePath', 'file_path')),
      cellId: pickString(input, 'cell_id', 'cellId'),
      cellType: pickString(input, 'cell_type', 'cellType'),
      editMode: asNotebookEditMode(pick(input, 'edit_mode', 'editMode')),
      newSource: pickString(input, 'new_source', 'newSource'),
      oldSource: pickString(input, 'old_source', 'oldSource'),
    }
  }

  if (tool === 'bash' || tool === 'shell' || tool === 'run_command') {
    return {
      name: 'bash',
      command: asString(pick(input, 'command', 'cmd')),
      workdir: pickString(input, 'workdir', 'cwd', 'workingDirectory', 'working_directory'),
    }
  }

  if (tool === 'read' || tool === 'read_file' || tool === 'view') {
    return { name: 'read_file', path: asString(pick(input, 'filePath', 'file_path', 'path')) }
  }

  if (tool === 'list' || tool === 'list_files' || tool === 'ls') {
    return { name: 'list_files', path: asString(pick(input, 'path', 'filePath', 'file_path'), '.') }
  }

  if (tool === 'grep' || tool === 'glob' || tool === 'search') {
    return {
      name: 'search',
      query: asString(pick(input, 'pattern', 'query', 'glob')),
      path: pickString(input, 'path'),
      include: pickString(input, 'include', 'glob', 'filePattern'),
    }
  }

  if (tool === 'todowrite' || tool === 'todo_write' || tool === 'todos') {
    return { name: 'todo', todos: parseTodos(pick(input, 'todos')) }
  }

  return { name: 'other', rawTool: name, raw: input }
}
