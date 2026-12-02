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

const snapshotFile = `export const counterSnapshot = 'Count is 1'
`

const legacyCounter = `export const legacyCounter = 'Count is 0'
export const legacyLabel = 'Counter legacy'
`

const legacyConfig = `export const legacyConfig = { enabled: false }
`

export const analysisBefore = '# Counter analysis\n\nUses a fixed increment.'
export const analysisAfter = '# Counter analysis\n\nThe step prop doubles increments.'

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
      timestamp: at(19),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Checking whether the old snapshot file is still used.' },
          {
            type: 'tool_use',
            id: 'cd-read-snapshot',
            name: 'Read',
            input: { file_path: 'src/Counter.snapshot.tsx' },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r6',
      timestamp: at(20),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'cd-read-snapshot',
            content: numbered(snapshotFile),
          },
        ],
      },
      toolUseResult: {
        type: 'text',
        file: {
          filePath: `${cwd}/src/Counter.snapshot.tsx`,
          content: snapshotFile,
          numLines: lineCount(snapshotFile),
          startLine: 1,
          totalLines: lineCount(snapshotFile),
        },
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a7',
      timestamp: at(22),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'The snapshot is obsolete; removing it.' },
          {
            type: 'tool_use',
            id: 'cd-rm',
            name: 'Bash',
            input: {
              command: 'rm src/Counter.snapshot.tsx',
              description: 'Remove obsolete snapshot',
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r7',
      timestamp: at(23),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-rm', content: '' }],
      },
      toolUseResult: { stdout: '', stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a8',
      timestamp: at(25),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Recording the updated analysis in the notebook.' },
          {
            type: 'tool_use',
            id: 'cd-notebook',
            name: 'NotebookEdit',
            input: {
              notebook_path: 'notebooks/analysis.ipynb',
              cell_id: 'cell-analysis',
              cell_type: 'markdown',
              edit_mode: 'replace',
              new_source: analysisAfter,
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r8',
      timestamp: at(26),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-notebook', content: 'Cell updated.' }],
      },
      toolUseResult: {
        old_source: analysisBefore,
        new_source: analysisAfter,
        edit_mode: 'replace',
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a9',
      timestamp: at(28),
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Counter now accepts a step prop and the test passes.' }],
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a10',
      timestamp: at(30),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'The legacy directory is no longer imported; I will stage a copy and then clean it up.' },
          {
            type: 'tool_use',
            id: 'cd-write-legacy',
            name: 'Write',
            input: { file_path: 'src/legacy/Counter.legacy.tsx', content: legacyCounter },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r9',
      timestamp: at(31),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-write-legacy', content: 'File created.' }],
      },
      toolUseResult: {
        type: 'create',
        filePath: `${cwd}/src/legacy/Counter.legacy.tsx`,
        content: legacyCounter,
        originalFile: null,
        structuredPatch: [],
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a11',
      timestamp: at(32),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'cd-write-legacy-config',
            name: 'Write',
            input: { file_path: 'src/legacy/config.ts', content: legacyConfig },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r10',
      timestamp: at(33),
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'cd-write-legacy-config', content: 'File created.' },
        ],
      },
      toolUseResult: {
        type: 'create',
        filePath: `${cwd}/src/legacy/config.ts`,
        content: legacyConfig,
        originalFile: null,
        structuredPatch: [],
      },
    },
    {
      type: 'assistant',
      uuid: 'cd-a12',
      timestamp: at(34),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'cd-rm-legacy',
            name: 'Bash',
            input: {
              command: 'rm -rf src/legacy',
              description: 'Remove the legacy directory',
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r11',
      timestamp: at(35),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-rm-legacy', content: '' }],
      },
      toolUseResult: { stdout: '', stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a13',
      timestamp: at(37),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Keeping a copy of the component under a renamed export.' },
          {
            type: 'tool_use',
            id: 'cd-cp',
            name: 'Bash',
            input: {
              command: 'cp src/Counter.tsx src/CounterCopy.tsx',
              description: 'Copy the component',
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r12',
      timestamp: at(38),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-cp', content: '' }],
      },
      toolUseResult: { stdout: '', stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a14',
      timestamp: at(40),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'cd-sed',
            name: 'Bash',
            input: {
              command: "sed -i 's/Counter/CounterCopy/g' src/CounterCopy.tsx",
              description: 'Rename the copied component',
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r13',
      timestamp: at(41),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-sed', content: '' }],
      },
      toolUseResult: { stdout: '', stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a15',
      timestamp: at(43),
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'A legacy test still loads the snapshot, so I will bring it back.' },
          {
            type: 'tool_use',
            id: 'cd-restore',
            name: 'Bash',
            input: {
              command: 'git restore src/Counter.snapshot.tsx',
              description: 'Restore the snapshot',
            },
          },
        ],
      },
    },
    {
      type: 'user',
      uuid: 'cd-r14',
      timestamp: at(44),
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'cd-restore', content: '' }],
      },
      toolUseResult: { stdout: '', stderr: '', interrupted: false },
    },
    {
      type: 'assistant',
      uuid: 'cd-a16',
      timestamp: at(46),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Counter now accepts a step prop, the copy is renamed, and the legacy directory is gone.',
          },
        ],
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
