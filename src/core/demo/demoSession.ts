import { SESSION_FORMAT_VERSION, type Session } from '../model'

const t0 = Date.UTC(2026, 10, 24, 9, 0, 0)

function at(seconds: number): number {
  return t0 + seconds * 1000
}

const counterBefore = `import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)

  return (
    <button onClick={() => setCount(count + 1)}>
      Count is {count}
    </button>
  )
}
`

const counterAfter = `import { useState } from 'react'

interface CounterProps {
  step?: number
}

export function Counter({ step = 1 }: CounterProps) {
  const [count, setCount] = useState(0)

  return (
    <button onClick={() => setCount((value) => value + step)}>
      Count is {count}
    </button>
  )
}
`

const testFile = `import { render, screen } from '@testing-library/react'
import { Counter } from './Counter'

describe('Counter', () => {
  it('increments by the configured step', () => {
    render(<Counter step={2} />)
    screen.getByRole('button').click()
    expect(screen.getByText('Count is 2')).toBeTruthy()
  })
})
`

const counterFinal = counterAfter.replace(
  '    <button onClick={() => setCount((value) => value + step)}>',
  `    <button
      aria-label="increment counter"
      onClick={() => setCount((value) => value + step)}
    >`,
)

const coverageReport = `Counter.tsx | 100% statements
Counter.test.tsx | 100% statements
`

const coverageJson = `{"total":{"statements":{"pct":100}}}`

export function createLegacyDemoSession(): Session {
  const session = createDemoSession()
  delete session.fsDeltas
  return session
}

export function createDemoSession(): Session {
  return {
    version: SESSION_FORMAT_VERSION,
    id: 'demo-session',
    source: 'generic',
    title: 'Demo: add configurable step to Counter',
    directory: 'C:/work/demo-app',
    createdAt: at(0),
    updatedAt: at(48),
    events: [
      {
        kind: 'user_message',
        id: 'demo-1',
        ts: at(0),
        text: 'Добавь в Counter настраиваемый шаг инкремента и покрой это тестом.',
      },
      {
        kind: 'reasoning',
        id: 'demo-2',
        ts: at(2),
        text: 'Нужно добавить проп step со значением по умолчанию 1 и обновить обработчик. Затем прогоню тесты.',
      },
      {
        kind: 'tool',
        id: 'demo-3',
        ts: at(4),
        callId: 'call-write-1',
        tool: {
          name: 'write_file',
          path: 'src/Counter.tsx',
          content: counterBefore,
        },
        status: 'completed',
        output: 'File written successfully.',
      },
      {
        kind: 'tool',
        id: 'demo-4',
        ts: at(9),
        callId: 'call-edit-1',
        tool: {
          name: 'edit_file',
          path: 'src/Counter.tsx',
          oldString: `export function Counter() {
  const [count, setCount] = useState(0)

  return (
    <button onClick={() => setCount(count + 1)}>`,
          newString: `interface CounterProps {
  step?: number
}

export function Counter({ step = 1 }: CounterProps) {
  const [count, setCount] = useState(0)

  return (
    <button onClick={() => setCount((value) => value + step)}>`,
          replaceAll: false,
        },
        status: 'completed',
        output: 'Edit applied successfully.',
      },
      {
        kind: 'tool',
        id: 'demo-4b',
        ts: at(11),
        callId: 'call-write-2',
        tool: {
          name: 'write_file',
          path: 'src/Counter.test.tsx',
          content: testFile,
        },
        status: 'completed',
        output: 'File written successfully.',
      },
      {
        kind: 'assistant_message',
        id: 'demo-5',
        ts: at(13),
        text: 'Готово: компонент принимает step, а обработчик использует функциональное обновление. Теперь проверю типы и тесты.',
      },
      {
        kind: 'tool',
        id: 'demo-6',
        ts: at(15),
        callId: 'call-bash-1',
        tool: { name: 'bash', command: 'npm test -- --run' },
        status: 'completed',
        output: 'RUN  v5.1.1 C:/work/demo-app\n\n ✓ src/Counter.test.tsx (2 tests) 31ms\n\n Test Files  1 passed (1)\n      Tests  2 passed (2)',
        durationMs: 1240,
      },
      {
        kind: 'tool',
        id: 'demo-6b',
        ts: at(19),
        callId: 'call-bash-2',
        tool: { name: 'bash', command: 'rm src/coverage.txt src/coverage.json' },
        status: 'completed',
        output: 'removed generated coverage files',
        durationMs: 180,
      },
      {
        kind: 'user_message',
        id: 'demo-7',
        ts: at(22),
        text: 'Отлично. Добавь ещё aria-label на кнопку.',
      },
      {
        kind: 'tool',
        id: 'demo-8',
        ts: at(24),
        callId: 'call-edit-2',
        tool: {
          name: 'edit_file',
          path: 'src/Counter.tsx',
          oldString: '    <button onClick={() => setCount((value) => value + step)}>',
          newString:
            '    <button\n      aria-label="increment counter"\n      onClick={() => setCount((value) => value + step)}\n    >',
          replaceAll: false,
        },
        status: 'completed',
        output: 'Edit applied successfully.',
      },
      {
        kind: 'assistant_message',
        id: 'demo-9',
        ts: at(28),
        text: `Финальный компонент:\n\n\`\`\`tsx\n${counterAfter}\`\`\`\n\nИзменения применены, тесты проходят.`,
      },
    ],
    fsDeltas: [
      {
        eventId: 'demo-3',
        files: [
          {
            path: 'src/Counter.tsx',
            kind: 'create',
            before: null,
            after: counterBefore,
          },
        ],
      },
      {
        eventId: 'demo-4',
        files: [
          {
            path: 'src/Counter.tsx',
            kind: 'modify',
            before: counterBefore,
            after: counterAfter,
          },
        ],
      },
      {
        eventId: 'demo-4b',
        files: [
          {
            path: 'src/Counter.test.tsx',
            kind: 'create',
            before: null,
            after: testFile,
          },
        ],
      },
      {
        eventId: 'demo-6',
        files: [
          {
            path: 'src/coverage.txt',
            kind: 'create',
            before: null,
            after: coverageReport,
          },
          {
            path: 'src/coverage.json',
            kind: 'create',
            before: null,
            after: coverageJson,
          },
        ],
      },
      {
        eventId: 'demo-6b',
        files: [
          {
            path: 'src/coverage.txt',
            kind: 'delete',
            before: coverageReport,
            after: null,
          },
          {
            path: 'src/coverage.json',
            kind: 'delete',
            before: coverageJson,
            after: null,
          },
        ],
      },
      {
        eventId: 'demo-8',
        files: [
          {
            path: 'src/Counter.tsx',
            kind: 'modify',
            before: counterAfter,
            after: counterFinal,
          },
        ],
      },
    ],
  }
}
