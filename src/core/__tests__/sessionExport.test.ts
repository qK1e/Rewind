import { describe, expect, it } from 'vitest'
import { parseSessionText } from '../adapters/generic'
import { buildReplay } from '../engine/replay'
import {
  sanitizeSession,
  sanitizeSessionPath,
  serializeSession,
  sessionExportFileName,
} from '../export/sessionExport'
import type { Session } from '../model'

const ROOT = 'C:\\Users\\anna\\work\\shop'
const PROJECT_FILE = `${ROOT}\\src\\cart.ts`

function sampleSession(): Session {
  return {
    version: 1,
    id: `${ROOT}\\rollout-2026-11-30.jsonl`,
    source: 'codex',
    title: 'Cart checkout: fix "total"',
    directory: ROOT,
    createdAt: 1_000,
    updatedAt: 3_000,
    origin: { platform: 'windows' },
    threadId: 'thread-private',
    threadSource: 'rollout',
    model: { id: 'gpt-6.2-sol', provider: 'openai' },
    usage: { inputTokens: 100, outputTokens: 20, cost: 0.5 },
    durationMs: 1_200,
    events: [
      {
        kind: 'user_message',
        id: 'e1',
        ts: 1_000,
        text: 'Исправь сумму в корзине',
      },
      {
        kind: 'tool',
        id: 'e2',
        ts: 2_000,
        callId: 'call-write',
        status: 'completed',
        tool: { name: 'write_file', path: PROJECT_FILE, content: 'export const total = 0\n' },
        patch: `--- ${PROJECT_FILE}\n+++ ${PROJECT_FILE}\n@@ -0,0 +1 @@\n+export const total = 0\n`,
        patchChanges: [
          {
            path: PROJECT_FILE,
            kind: 'modify',
            diff: `--- ${PROJECT_FILE}\n+++ ${PROJECT_FILE}\n`,
          },
        ],
      },
      {
        kind: 'tool',
        id: 'e3',
        ts: 3_000,
        callId: 'call-bash',
        status: 'completed',
        tool: {
          name: 'bash',
          command: `cat "${PROJECT_FILE}"`,
          workdir: ROOT,
        },
        output: PROJECT_FILE,
      },
    ],
    fsDeltas: [
      {
        eventId: 'e2',
        files: [
          {
            path: PROJECT_FILE,
            kind: 'modify',
            before: '',
            after: 'export const total = 0\n',
          },
        ],
      },
    ],
  }
}

describe('sanitizeSessionPath', () => {
  it('делает пути внутри Windows-проекта относительными', () => {
    expect(sanitizeSessionPath(PROJECT_FILE, ROOT)).toBe('src/cart.ts')
    expect(sanitizeSessionPath('C:/Users/anna/work/shop/docs/readme.md', ROOT)).toBe(
      'docs/readme.md',
    )
  })

  it('делает пути внутри POSIX-проекта относительными', () => {
    expect(sanitizeSessionPath('/home/anna/project/src/main.ts', '/home/anna/project')).toBe(
      'src/main.ts',
    )
  })

  it('оставляет от пути вне проекта только имя файла', () => {
    expect(
      sanitizeSessionPath('/home/anna/.config/app/settings.json', '/home/anna/project'),
    ).toBe('settings.json')
    expect(sanitizeSessionPath('D:\\secrets\\token.txt', ROOT)).toBe('token.txt')
  })

  it('не меняет уже относительный путь', () => {
    expect(sanitizeSessionPath('./src/cart.ts')).toBe('src/cart.ts')
    expect(sanitizeSessionPath('src\\cart.ts')).toBe('src/cart.ts')
  })
})

describe('sanitizeSession', () => {
  it('удаляет локальные пути и служебные идентификаторы', () => {
    const sanitized = sanitizeSession(sampleSession())

    expect(sanitized.directory).toBe('shop')
    expect(sanitized.id).toBe('rollout-2026-11-30.jsonl')
    expect(sanitized.origin).toBeUndefined()
    expect(sanitized.threadId).toBeUndefined()
    expect(sanitized.threadSource).toBeUndefined()

    const write = sanitized.events[1]
    expect(write.kind).toBe('tool')
    if (write.kind !== 'tool') throw new Error('ожидался tool-шаг')
    expect(write.tool.name).toBe('write_file')
    if (write.tool.name !== 'write_file') throw new Error('ожидался write_file')
    expect(write.tool.path).toBe('src/cart.ts')
    expect(write.patch).toContain('--- src/cart.ts')
    expect(write.patch).not.toContain('C:\\Users')
    expect(write.patchChanges?.[0]?.path).toBe('src/cart.ts')
    expect(write.patchChanges?.[0]?.diff).not.toContain('anna')

    const bash = sanitized.events[2]
    if (bash.kind !== 'tool' || bash.tool.name !== 'bash') throw new Error('ожидался bash')
    expect(bash.tool.workdir).toBe('.')
    expect(bash.tool.command).toBe('cat "src/cart.ts"')
    expect(bash.output).toBe('src/cart.ts')
    expect(sanitized.fsDeltas?.[0]?.files[0]?.path).toBe('src/cart.ts')
  })

  it('не мутирует исходную сессию', () => {
    const session = sampleSession()
    sanitizeSession(session)

    expect(session.directory).toBe(ROOT)
    expect(session.origin).toEqual({ platform: 'windows' })
    const write = session.events[1]
    if (write.kind !== 'tool' || write.tool.name !== 'write_file') throw new Error('ожидался tool')
    expect(write.tool.path).toBe(PROJECT_FILE)
  })

  it('сохраняет модель сессии при санитизации и повторном импорте', () => {
    const sanitized = sanitizeSession(sampleSession())
    expect(sanitized.model).toEqual({ id: 'gpt-6.2-sol', provider: 'openai' })

    const imported = parseSessionText(serializeSession(sampleSession()))
    expect(imported.model).toEqual({ id: 'gpt-6.2-sol', provider: 'openai' })
  })

  it('сохраняет все модели и переключения при повторном импорте', () => {
    const session = sampleSession()
    session.models = [
      { id: 'gpt-6.2-sol', provider: 'openai' },
      { id: 'gpt-6.2-luna', provider: 'openai' },
    ]
    session.modelSwitches = [
      { ts: 2_000, model: { id: 'gpt-6.2-luna', provider: 'openai' } },
    ]

    const imported = parseSessionText(serializeSession(session))
    expect(imported.models).toEqual([
      { id: 'gpt-6.2-sol', provider: 'openai' },
      { id: 'gpt-6.2-luna', provider: 'openai' },
    ])
    expect(imported.modelSwitches).toEqual([
      { ts: 2_000, model: { id: 'gpt-6.2-luna', provider: 'openai' } },
    ])
  })

  it('сохраняет расход и длительность при санитизации и повторном импорте', () => {
    const sanitized = sanitizeSession(sampleSession())
    expect(sanitized.usage).toEqual({ inputTokens: 100, outputTokens: 20, cost: 0.5 })
    expect(sanitized.durationMs).toBe(1_200)

    const imported = parseSessionText(serializeSession(sampleSession()))
    expect(imported.usage).toEqual({ inputTokens: 100, outputTokens: 20, cost: 0.5 })
    expect(imported.durationMs).toBe(1_200)
  })

  it('сохраняет расход хода в событии при повторном импорте', () => {
    const session = sampleSession()
    const event = session.events[0]
    if (event.kind !== 'user_message') throw new Error('ожидалось сообщение')
    event.usage = { cost: 0.25, inputTokens: 10 }

    const imported = parseSessionText(serializeSession(session))
    expect(imported.events[0].usage).toEqual({ cost: 0.25, inputTokens: 10 })
  })
})

describe('serializeSession', () => {
  it('пишет версию, события и дельты без локальных путей', () => {
    const text = serializeSession(sampleSession())
    const payload = JSON.parse(text) as Session

    expect(text.endsWith('\n')).toBe(true)
    expect(payload.version).toBe(1)
    expect(payload.events).toHaveLength(3)
    expect(payload.fsDeltas).toHaveLength(1)
    expect(text).not.toContain('C:\\Users')
    expect(text).not.toContain('anna')
    expect(text).not.toContain('thread-private')
  })

  it('повторная сериализация даёт тот же JSON', () => {
    const session = sampleSession()
    expect(serializeSession(session)).toBe(serializeSession(session))
  })

  it('переживает повторное открытие с тем же таймлайном и файлами', () => {
    const original = sampleSession()
    const imported = parseSessionText(serializeSession(original))

    expect(imported.source).toBe('codex')
    expect(imported.fsDeltas?.[0]?.files[0]?.path).toBe('src/cart.ts')
    const importedWrite = imported.events[1]
    if (importedWrite.kind !== 'tool') throw new Error('ожидался tool')
    expect(importedWrite.patchChanges?.[0]?.path).toBe('src/cart.ts')

    const originalReplay = buildReplay(original)
    const importedReplay = buildReplay(imported)

    expect(importedReplay.steps).toHaveLength(originalReplay.steps.length)
    expect(importedReplay.finalFiles.get('src/cart.ts')).toBe('export const total = 0\n')
    expect(importedReplay.steps[1]?.durationMs).toBe(
      originalReplay.steps[1]?.durationMs,
    )
  })
})

describe('sessionExportFileName', () => {
  it('собирает имя из источника, названия и даты', () => {
    expect(
      sessionExportFileName(
        { source: 'codex', title: 'Cart checkout: fix "total"' },
        new Date(2026, 10, 30),
      ),
    ).toBe('rewind-codex-cart-checkout-fix-total-2026-11-30.json')
  })

  it('подставляет session для пустого названия', () => {
    expect(
      sessionExportFileName({ source: 'generic', title: '  ' }, new Date(2026, 0, 5)),
    ).toBe('rewind-generic-session-2026-01-05.json')
  })
})
