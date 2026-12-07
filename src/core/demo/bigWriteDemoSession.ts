import { SESSION_FORMAT_VERSION, type Session } from '../model'

const t0 = Date.UTC(2026, 11, 7, 9, 0, 0)
const LINE_COUNT = 1500

/**
 * Демонстрационная сессия с большим `write_file`: нужна для e2e-проверок
 * предельной длительности шага и порционной выдачи содержимого.
 */
export function createBigWriteDemoSession(): Session {
  const content = Array.from(
    { length: LINE_COUNT },
    (_, index) => `export const value${index} = ${index}`,
  ).join('\n')

  return {
    version: SESSION_FORMAT_VERSION,
    id: 'demo-big-write',
    source: 'generic',
    title: 'Demo: большой write',
    directory: 'C:/work/big-write',
    createdAt: t0,
    updatedAt: t0 + 5000,
    events: [
      {
        kind: 'user_message',
        id: 'big-write-1',
        ts: t0,
        text: 'Сгенерируй большой файл с константами.',
      },
      {
        kind: 'tool',
        id: 'big-write-2',
        ts: t0 + 1000,
        callId: 'call-big-write',
        tool: {
          name: 'write_file',
          path: 'src/generated/large.ts',
          content,
        },
        status: 'completed',
        output: 'File written successfully.',
      },
      {
        kind: 'assistant_message',
        id: 'big-write-3',
        ts: t0 + 5000,
        text: 'Готово: файл создан.',
      },
    ],
    fsDeltas: [
      {
        eventId: 'big-write-2',
        files: [
          {
            path: 'src/generated/large.ts',
            kind: 'create',
            before: null,
            after: content,
          },
        ],
      },
    ],
  }
}
