import type { OpencodeRawSession } from '../../adapters/opencode'

/**
 * Сокращённая копия реальной сессии opencode 2.4.x: части лежат в `session_part`,
 * снапшот — в `session_message.data.snapshot`.
 */
export function opencodeV2Raw(): OpencodeRawSession {
  return {
    schema: 'v2',
    session: {
      id: 'ses_v2',
      project_id: 'project-v2',
      title: 'V2 session',
      directory: 'C:/work/project',
      time_created: 1000,
      time_updated: 2000,
    },
    messages: [
      {
        id: 'msg-user',
        type: 'user',
        time_created: 1000,
        data: {
          text: 'Проверь файл и поправь',
          time: { created: 1000 },
        },
      },
      {
        id: 'msg-asst',
        type: 'assistant',
        time_created: 1100,
        data: {
          content: [],
          snapshot: {
            start: 'tree-a',
            end: 'tree-b',
            files: ['src/app.ts', 'src/new.ts'],
          },
          time: { created: 1100, completed: 1800 },
        },
      },
      {
        id: 'msg-asst-2',
        type: 'assistant',
        time_created: 1900,
        data: {
          content: [],
          snapshot: { start: 'tree-b', end: 'tree-b', files: [] },
          time: { created: 1900, completed: 1950 },
        },
      },
    ],
    parts: [
      {
        id: 'msg-asst:0',
        message_id: 'msg-asst',
        time_created: 1200,
        data: {
          type: 'reasoning',
          text: 'Сначала прочитаю файл.',
          time: { created: 1200, completed: 1300 },
        },
      },
      {
        id: 'call-read',
        message_id: 'msg-asst',
        time_created: 1400,
        data: {
          type: 'tool',
          id: 'call-read',
          name: 'read',
          state: {
            status: 'completed',
            input: { path: 'src/app.ts' },
            content: [
              {
                type: 'text',
                text: 'Read file C:\\work\\project\\src\\app.ts, lines 1-2\n1: one\n2: two',
              },
            ],
            metadata: { truncated: false },
          },
          time: { created: 1400, ran: 1410, completed: 1420 },
        },
      },
      {
        id: 'call-edit',
        message_id: 'msg-asst',
        time_created: 1500,
        data: {
          type: 'tool',
          id: 'call-edit',
          name: 'edit',
          state: {
            status: 'completed',
            input: {
              path: 'src/app.ts',
              oldString: 'one',
              newString: 'two',
            },
            content: [{ type: 'text', text: 'Edit applied successfully.' }],
            metadata: { truncated: false },
          },
          time: { created: 1500, ran: 1510, completed: 1600 },
        },
      },
      {
        id: 'msg-asst:3',
        message_id: 'msg-asst',
        time_created: 1700,
        data: {
          type: 'text',
          text: 'Готово.',
          time: { created: 1700, completed: 1800 },
        },
      },
    ],
  }
}

/**
 * Старая v2-сессия (opencode 1.19): `session_part` пуст, а ответ ассистента
 * целиком лежит в `session_message.data.content`.
 */
export function opencodeV2InlineRaw(): OpencodeRawSession {
  return {
    schema: 'v2',
    session: {
      id: 'ses_v2_inline',
      project_id: 'project-v2',
      title: 'Inline v2 session',
      directory: 'C:/work/project',
      time_created: 1000,
      time_updated: 1500,
    },
    messages: [
      {
        id: 'msg-old-user',
        type: 'user',
        time_created: 1000,
        data: {
          text: 'Привет',
          time: { created: 1000 },
        },
      },
      {
        id: 'msg-old-asst',
        type: 'assistant',
        time_created: 1100,
        data: {
          content: [
            {
              type: 'reasoning',
              text: 'Думаю.',
              time: { created: 1200, completed: 1250 },
            },
            {
              type: 'tool',
              id: 'call-old-shell',
              name: 'shell',
              state: {
                status: 'completed',
                input: { command: 'npm test' },
                content: [{ type: 'text', text: 'passed' }],
                metadata: { output: 'passed', exit: 0 },
              },
              time: { created: 1300, completed: 1400 },
            },
          ],
          snapshot: {
            start: 'tree-old-a',
            end: 'tree-old-b',
            files: ['src/old.ts'],
          },
          time: { created: 1100, completed: 1450 },
        },
      },
    ],
    parts: [],
  }
}
