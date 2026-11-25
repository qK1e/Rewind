import type { ToolCall } from '../core/model'
import { parseApplyPatch } from '../core/adapters/codexPatches'

export interface ToolInfo {
  label: string
  target: string
  detail?: string
  touchesFiles: boolean
}

export function describeTool(tool: ToolCall): ToolInfo {
  switch (tool.name) {
    case 'write_file':
      return { label: 'write', target: tool.path, touchesFiles: true }
    case 'edit_file':
      return { label: 'edit', target: tool.path, touchesFiles: true }
    case 'multi_edit':
      return {
        label: 'multi-edit',
        target: tool.path,
        detail: `${tool.edits.length} edit(s)`,
        touchesFiles: true,
      }
    case 'bash':
      return { label: 'bash', target: tool.command, detail: tool.workdir, touchesFiles: false }
    case 'read_file':
      return { label: 'read', target: tool.path, touchesFiles: false }
    case 'list_files':
      return { label: 'list', target: tool.path, touchesFiles: false }
    case 'search':
      return {
        label: 'search',
        target: tool.query,
        detail: tool.path ?? tool.include,
        touchesFiles: false,
      }
    case 'todo':
      return {
        label: 'todo',
        target: `${tool.todos.length} item(s)`,
        touchesFiles: false,
      }
    default: {
      if (tool.rawTool === 'apply_patch') {
        const files = typeof tool.raw === 'string' ? parseApplyPatch(tool.raw).length : 0
        return {
          label: 'patch',
          target: files > 0 ? `${files} файл(ов)` : '',
          touchesFiles: true,
        }
      }
      return { label: tool.rawTool, target: '', touchesFiles: false }
    }
  }
}
