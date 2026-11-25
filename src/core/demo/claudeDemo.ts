import { buildClaudeSession } from '../adapters/claude'
import { buildClaudeDeltas } from '../adapters/claudeDeltas'
import type { Session } from '../model'

const t0 = Date.UTC(2026, 10, 24, 9, 0, 0)

function at(seconds: number): string {
  return new Date(t0 + seconds * 1000).toISOString()
}

const cwd = 'C:/work/claude-demo'

const counterBefore = `import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)

  return <button onClick={() => setCount(count + 1)}>Count is {count}</button>
}
`

const counterWithProps = counterBefore.replace(
  'export function Counter() {',
  `interface CounterProps {
  step?: number
}

export function Counter({ step = 1 }: CounterProps) {`,
)

const testFile = `import { render, screen } from '@testing-library/react'
import { Counter } from './Counter'

describe('Counter', () => {
  it('increments by the configured step', () => {
    render(<Counter step={2} />)
    screen.getByRole('button').click()
    expect(screen.getByText('Count is 2 (step 2)')).toBeTruthy()
  })
})
`

const testOutput = `PASS src/Counter.test.tsx
Tests: 1 passed, 1 total
`

function lineCount(content: string): number {
  return content.replace(/\n$/, '').split('\n').length
}

function numbered(content: string): string {
  return content
    .split('\n')
    .map((line, index) => `${String(index + 1).padStart(6)}→${line}`)
    .join('\n')
}

function counterPath(): string {
  return `${cwd}/src/Counter.tsx`
}

function records(): unknown[] {
  return [
    {
      type: 'user',
      sessionId: 'claude-demo',
      cwd,
      uuid: 'cd-u1',
      timestamp: at(0),
      message: { role: 'user', content: 'Add a configurable step to Counter and cover it with a test.' },
    },
    {
      type: 'assistant',
      uuid: 'cd-a1',
      timestamp: at(2),
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'I need to read the component before editing it.' },
          { type: 'text', text: 'Reading the current component first.' },
          { type: 'tool_use', id: 'cd-read', name: 'Read', input: { file_path: 'src/Counter.tsx' } },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r1',
      timestamp: at(3),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'cd-read',
            content: numbered(counterBefore),
          },
        ],
      },
      toolUseResult: {
        type: 'text',
        file: {
          filePath: counterPath(),
          content: counterBefore,
          numLines: lineCount(counterBefore),
          startLine: 1,
          totalLines: lineCount(counterBefore),
        },
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a2',
      timestamp: at(5),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Adding a props interface and the default step.' },
          {
            type: 'tool_use',
            id: 'cd-edit',
            name: 'Edit',
            input: {
              file_path: 'src/Counter.tsx',
              old_string: 'export function Counter() {',
              new_string: `interface CounterProps {
  step?: number
}

export function Counter({ step = 1 }: CounterProps) {`,
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r2',
      timestamp: at(6),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'cd-edit',
            content: 'The file src/Counter.tsx has been updated.',
          },
        ],
      },
      toolUseResult: {
        filePath: counterPath(),
        oldString: 'export function Counter() {',
        newString: `interface CounterProps {
  step?: number
}

export function Counter({ step = 1 }: CounterProps) {`,
        replaceAll: false,
        originalFile: counterBefore,
        structuredPatch: [],
        userModified: false,
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a3',
      timestamp: at(8),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'cd-multi',
            name: 'MultiEdit',
            input: {
              file_path: 'src/Counter.tsx',
              edits: [
                {
                  old_string: 'onClick={() => setCount(count + 1)}',
                  new_string: 'onClick={() => setCount((value) => value + step)}',
                },
                {
                  old_string: 'Count is {count}',
                  new_string: 'Count is {count} (step {step})',
                },
              ],
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r3',
      timestamp: at(9),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'cd-multi',
            content: 'Applied 2 edits to src/Counter.tsx.',
          },
        ],
      },
      toolUseResult: {
        filePath: counterPath(),
        originalFileContents: counterWithProps,
        edits: [
          {
            old_string: 'onClick={() => setCount(count + 1)}',
            new_string: 'onClick={() => setCount((value) => value + step)}',
            replace_all: false,
          },
          {
            old_string: 'Count is {count}',
            new_string: 'Count is {count} (step {step})',
            replace_all: false,
          },
        ],
        structuredPatch: [],
        userModified: false,
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a4',
      timestamp: at(11),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Adding a test for the new prop.' },
          {
            type: 'tool_use',
            id: 'cd-write',
            name: 'Write',
            input: { file_path: 'src/Counter.test.tsx', content: testFile },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r4',
      timestamp: at(12),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-write', content: 'File created.' }],
      },
      toolUseResult: {
        type: 'create',
        filePath: `${cwd}/src/Counter.test.tsx`,
        content: testFile,
        originalFile: null,
        structuredPatch: [],
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a5',
      timestamp: at(14),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'cd-bash',
            name: 'Bash',
            input: { command: 'npm test -- --run Counter', description: 'Run Counter tests' },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r5',
      timestamp: at(17),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-bash', content: testOutput }],
      },
      toolUseResult: { stdout: testOutput, stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a6',
      timestamp: at(18),
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Counter now accepts a step prop and the test passes.' }],
      },
    },
  ]
}

export function createClaudeDemoSession(): Session {
  const demoRecords = records()
  const session = buildClaudeSession(demoRecords, 'claude-demo')
  const deltas = buildClaudeDeltas(session, demoRecords)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}
