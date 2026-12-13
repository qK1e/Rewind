import type { ToolCall, ToolPatch } from '../core/model'
import { parseApplyPatch } from '../core/adapters/codexPatches'

export interface ToolInfo {
  label: string
  target: string
  detail?: string
  touchesFiles: boolean
  /** Цель — путь, её можно сокращать относительно рабочего пространства. */
  targetPath?: boolean
  /** Detail — путь, его можно сокращать; glob и текст не сокращаются. */
  detailPath?: boolean
}

function rawString(raw: unknown, ...keys: string[]): string {
  if (!raw || typeof raw !== 'object') return ''
  const record = raw as Record<string, unknown>
  for (const key of keys) {
    if (typeof record[key] === 'string') return record[key]
  }
  return ''
}

function agentTarget(raw: unknown): string {
  return rawString(raw, 'agentPath', 'target', 'task_name')
}

export function describeTool(tool: ToolCall, patches?: ToolPatch[]): ToolInfo {
  switch (tool.name) {
    case 'write_file':
      return { label: 'write', target: tool.path, touchesFiles: true, targetPath: true }
    case 'edit_file':
      return { label: 'edit', target: tool.path, touchesFiles: true, targetPath: true }
    case 'multi_edit':
      return {
        label: 'multi-edit',
        target: tool.path,
        detail: `${tool.edits.length} edit(s)`,
        touchesFiles: true,
        targetPath: true,
      }
    case 'notebook_edit': {
      const cell = tool.cellId ? `cell ${tool.cellId}` : tool.cellType
      return {
        label: 'notebook',
        target: tool.path,
        detail: [cell, tool.editMode].filter(Boolean).join(' · '),
        touchesFiles: true,
        targetPath: true,
      }
    }
    case 'bash':
      return {
        label: 'bash',
        target: tool.command,
        detail: tool.workdir,
        touchesFiles: false,
        detailPath: true,
      }
    case 'read_file':
      return { label: 'read', target: tool.path, touchesFiles: false, targetPath: true }
    case 'list_files':
      return { label: 'list', target: tool.path, touchesFiles: false, targetPath: true }
    case 'search':
      return {
        label: 'search',
        target: tool.query,
        detail: tool.path ?? tool.include,
        touchesFiles: false,
        detailPath: tool.path !== undefined,
      }
    case 'todo':
      return {
        label: 'todo',
        target: `${tool.todos.length} item(s)`,
        touchesFiles: false,
      }
    default: {
      if (tool.rawTool === 'apply_patch') {
        const files = patches?.length
          ? patches.length
          : typeof tool.raw === 'string'
            ? parseApplyPatch(tool.raw).length
            : 0
        return {
          label: 'patch',
          target: files > 0 ? `${files} файл(ов)` : '',
          touchesFiles: true,
        }
      }
      if (tool.rawTool.startsWith('subagent_')) {
        return {
          label: tool.rawTool === 'subagent_completed' ? 'agent done' : 'agent',
          target: agentTarget(tool.raw),
          touchesFiles: false,
        }
      }
      if (tool.rawTool === 'spawn_agent') {
        return {
          label: 'agent',
          target: rawString(tool.raw, 'task_name', 'agent_type'),
          touchesFiles: false,
        }
      }
      if (tool.rawTool === 'wait_agent') {
        return { label: 'wait agent', target: rawString(tool.raw, 'target'), touchesFiles: false }
      }
      if (tool.rawTool === 'followup_task' || tool.rawTool === 'send_message') {
        return {
          label: tool.rawTool === 'followup_task' ? 'follow-up' : 'message',
          target: rawString(tool.raw, 'target'),
          touchesFiles: false,
        }
      }
      if (tool.rawTool === 'list_agents') {
        return { label: 'agents', target: '', touchesFiles: false }
      }
      return { label: tool.rawTool, target: '', touchesFiles: false }
    }
  }
}
