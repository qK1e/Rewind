import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizePath } from './project.mjs'

function record(timestamp, type, payload) {
  return JSON.stringify({ timestamp, type, payload })
}

function rolloutLines({ title, directory }) {
  return [
    record('2026-12-02T09:00:00.000Z', 'session_meta', {
      id: 'thread-desktop-e2e',
      session_id: 'thread-desktop-e2e',
      timestamp: '2026-12-02T09:00:00.000Z',
      cwd: directory,
    }),
    record('2026-12-02T09:00:01.000Z', 'response_item', {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: title }],
    }),
    record('2026-12-02T09:00:02.000Z', 'response_item', {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Первый ответ Codex.' }],
    }),
    record('2026-12-02T09:00:03.000Z', 'response_item', {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Второй ответ Codex.' }],
    }),
    record('2026-12-02T09:00:04.000Z', 'event_msg', {
      type: 'item_completed',
      item: {
        id: 'codex-patch-1',
        type: 'FileChange',
        status: 'completed',
        changes: {
          [`${directory}/src/codex.ts`]: {
            type: 'add',
            content: 'export const codex = true\n',
            unified_diff: '@@ -0,0 +1 @@\n+export const codex = true',
          },
        },
      },
    }),
  ].join('\n')
}

/**
 * Готовит `REWIND_CODEX_HOME`: индекс `state_5.sqlite` и rollout-файл.
 * Индекс проверяется приложением в первую очередь, rollout — источник событий.
 */
export function createCodexFixture({ root, directory, title }) {
  const home = join(root, 'codex')
  const sessions = join(home, 'sessions', '2026', '12', '02')
  mkdirSync(sessions, { recursive: true })

  const rolloutPath = join(sessions, 'rollout-2026-12-02T09-00-00-desktop-e2e.jsonl')
  const initialText = rolloutLines({ title, directory })
  writeFileSync(rolloutPath, `${initialText}\n`)

  const db = new DatabaseSync(join(home, 'state_5.sqlite'))
  try {
    db.exec(`
      create table threads (
        id text primary key,
        rollout_path text not null,
        cwd text,
        title text,
        first_user_message text,
        archived integer default 0,
        created_at_ms integer,
        updated_at_ms integer
      );
    `)
    db.prepare(
      `insert into threads (id, rollout_path, cwd, title, first_user_message, archived, created_at_ms, updated_at_ms)
       values (?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(
      'thread-desktop-e2e',
      rolloutPath,
      directory,
      title,
      title,
      1_764_662_400_000,
      1_764_662_403_000,
    )
  } finally {
    db.close()
  }

  return {
    home: normalizePath(home),
    path: normalizePath(rolloutPath),
    id: 'thread-desktop-e2e',
    title,
    directory: normalizePath(directory),
    initialText: `${initialText}\n`,
  }
}

/** Дописывает ответ ассистента — событие, которое должен подхватить live-режим. */
export function appendCodexAssistant(path, text) {
  appendFileSync(
    path,
    `${record('2026-12-02T09:05:00.000Z', 'response_item', {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text }],
    })}\n`,
  )
}

/** Перезаписывает rollout коротким содержимым: имитация усечённого источника. */
export function rewriteCodexRollout(path) {
  writeFileSync(path, `${record('2026-12-02T09:05:00.000Z', 'session_meta', {
    id: 'thread-desktop-e2e',
    cwd: 'C:/desktop-e2e/truncated',
  })}\n`)
}
