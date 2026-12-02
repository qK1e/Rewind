import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizePath } from './project.mjs'

const TIMESTAMP = '2026-12-02T10:00:01.000Z'

function record(payload) {
  return JSON.stringify(payload)
}

export const CLAUDE_FILE_CONTENT = 'export const claude = true\n'

/**
 * Минимальный транскрипт Claude Code с `tool_use`/`tool_result`:
 * приложению этого достаточно, чтобы открыть сессию по пути и восстановить файл.
 */
export function createClaudeFixture({ root, directory }) {
  const dir = join(root, 'claude')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'session-desktop-claude.jsonl')
  const filePath = `${normalizePath(directory)}/src/claude.ts`

  const records = [
    record({
      type: 'user',
      sessionId: 'session-desktop-claude',
      cwd: normalizePath(directory),
      uuid: 'u-user-1',
      timestamp: TIMESTAMP,
      message: { role: 'user', content: 'Desktop Claude session' },
    }),
    record({
      type: 'assistant',
      sessionId: 'session-desktop-claude',
      uuid: 'a-tool-1',
      timestamp: TIMESTAMP,
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'claude-write-1',
            name: 'Write',
            input: { file_path: 'src/claude.ts', content: CLAUDE_FILE_CONTENT },
          },
        ],
      },
    }),
    record({
      type: 'user',
      sessionId: 'session-desktop-claude',
      uuid: 'u-result-1',
      timestamp: TIMESTAMP,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'claude-write-1', content: 'ok' }],
      },
      toolUseResult: {
        type: 'create',
        filePath,
        content: CLAUDE_FILE_CONTENT,
        originalFile: null,
        structuredPatch: [],
      },
    }),
    record({
      type: 'assistant',
      sessionId: 'session-desktop-claude',
      uuid: 'a-text-1',
      timestamp: TIMESTAMP,
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Claude готово.' }],
      },
    }),
  ]

  const text = `${records.join('\n')}\n`
  writeFileSync(path, text)

  return {
    path: normalizePath(path),
    text,
    title: 'Desktop Claude session',
    file: filePath,
    fileContent: CLAUDE_FILE_CONTENT,
  }
}

/** Дописывает ответ ассистента в транскрипт Claude Code. */
export function appendClaudeAssistant(path, text) {
  appendFileSync(
    path,
    `${record({
      type: 'assistant',
      sessionId: 'session-desktop-claude',
      uuid: `a-live-${Date.now()}`,
      timestamp: '2026-12-02T10:05:00.000Z',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text }],
      },
    })}\n`,
  )
}
