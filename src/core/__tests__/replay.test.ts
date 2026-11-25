import { describe, expect, it } from 'vitest'
import {
  activeStepIndex,
  adjacentStepIndex,
  buildReplay,
  fileChangeIndices,
  filesAt,
  findChangeIndex,
  isConsoleStep,
  isFileChange,
  revealFraction,
  sessionChangeIndices,
  stepFraction,
  type Replay,
} from '../engine/replay'
import { buildSchedule, DEFAULT_TIMING } from '../engine/timing'
import { createDemoSession } from '../demo/demoSession'
import { parseClaudeTranscript } from '../adapters/claude'
import { parseSessionText } from '../adapters/generic'
import { SESSION_FORMAT_VERSION, type Session, type SessionEvent } from '../model'

function sessionOf(events: SessionEvent[]): Session {
  return {
    version: SESSION_FORMAT_VERSION,
    id: 'test',
    source: 'generic',
    title: 'test',
    events,
  }
}

function sampleSession(): Session {
  return sessionOf([
    { kind: 'user_message', id: 'e1', ts: 0, text: 'make a file' },
    {
      kind: 'tool',
      id: 'e2',
      ts: 100,
      callId: 'c1',
      tool: { name: 'write_file', path: 'src/a.ts', content: 'const a = 1\n' },
      status: 'completed',
    },
    {
      kind: 'tool',
      id: 'e3',
      ts: 200,
      callId: 'c2',
      tool: {
        name: 'edit_file',
        path: 'src/a.ts',
        oldString: '1',
        newString: '2',
        replaceAll: false,
      },
      status: 'completed',
    },
    {
      kind: 'tool',
      id: 'e4',
      ts: 300,
      callId: 'c3',
      tool: { name: 'bash', command: 'npm test' },
      status: 'completed',
      output: 'ok',
    },
  ])
}

describe('buildReplay', () => {
  it('applies file mutations in order', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(replay.steps).toHaveLength(4)
    expect(replay.steps[1].fs).toMatchObject({ kind: 'create', path: 'src/a.ts' })
    expect(replay.steps[2].fs).toMatchObject({ kind: 'modify', after: 'const a = 2\n' })
    expect(replay.finalFiles.get('src/a.ts')).toBe('const a = 2\n')
  })

  it('reconstructs file state at any step boundary', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(filesAt(replay, 0).size).toBe(0)
    expect(filesAt(replay, 2).get('src/a.ts')).toBe('const a = 1\n')
    expect(filesAt(replay, 3).get('src/a.ts')).toBe('const a = 2\n')
    expect(filesAt(replay, 99).get('src/a.ts')).toBe('const a = 2\n')
  })

  it('marks edits to unknown files as conflicts', () => {
    const replay: Replay = buildReplay(
      sessionOf([
        {
          kind: 'tool',
          id: 'x',
          ts: 0,
          callId: 'c',
          tool: {
            name: 'edit_file',
            path: 'nope.ts',
            oldString: 'a',
            newString: 'b',
            replaceAll: false,
          },
          status: 'completed',
        },
      ]),
      DEFAULT_TIMING,
    )
    expect(replay.steps[0].conflict).toBe(true)
    expect(replay.finalFiles.size).toBe(0)
  })

  it('computes total duration and active steps', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(replay.totalMs).toBeGreaterThan(0)
    expect(activeStepIndex(replay.steps, 0)).toBe(0)
    expect(activeStepIndex(replay.steps, replay.totalMs)).toBe(replay.steps.length - 1)
  })
})

describe('fs deltas', () => {
  function deltaSession(): Session {
    const session = sessionOf([
      {
        kind: 'tool',
        id: 'e1',
        ts: 0,
        callId: 'c1',
        tool: { name: 'bash', command: 'touch src/a.ts' },
        status: 'completed',
      },
      {
        kind: 'tool',
        id: 'e2',
        ts: 1,
        callId: 'c2',
        tool: { name: 'bash', command: 'cp src/a.ts src/b.ts' },
        status: 'completed',
      },
      {
        kind: 'tool',
        id: 'e3',
        ts: 2,
        callId: 'c3',
        tool: { name: 'bash', command: 'rm src/b.ts' },
        status: 'completed',
      },
    ])
    session.fsDeltas = [
      {
        eventId: 'e1',
        files: [{ path: 'src/a.ts', kind: 'create', before: null, after: 'one' }],
      },
      {
        eventId: 'e2',
        files: [
          { path: 'src/a.ts', kind: 'modify', before: 'one', after: 'two' },
          { path: 'src/b.ts', kind: 'create', before: null, after: 'two' },
        ],
      },
      {
        eventId: 'e3',
        files: [{ path: 'src/b.ts', kind: 'delete', before: 'two', after: null }],
      },
    ]
    return session
  }

  it('applies create, modify and delete deltas at step boundaries', () => {
    const replay = buildReplay(deltaSession(), DEFAULT_TIMING)
    expect(filesAt(replay, 0).size).toBe(0)
    expect(filesAt(replay, 1).get('src/a.ts')).toBe('one')
    expect(filesAt(replay, 2).get('src/a.ts')).toBe('two')
    expect(filesAt(replay, 2).get('src/b.ts')).toBe('two')
    expect(filesAt(replay, 3).has('src/b.ts')).toBe(false)
    expect(replay.finalFiles.get('src/a.ts')).toBe('two')
    expect(replay.finalFiles.has('src/b.ts')).toBe(false)
  })

  it('prefers a reconstructed delta over a conflicting tool mutation', () => {
    const session = sessionOf([
      {
        kind: 'tool',
        id: 'e1',
        ts: 0,
        callId: 'c1',
        tool: {
          name: 'edit_file',
          path: 'src/pre-existing.ts',
          oldString: 'missing',
          newString: 'new',
          replaceAll: false,
        },
        status: 'completed',
      },
    ])
    session.fsDeltas = [
      {
        eventId: 'e1',
        files: [
          {
            path: 'src/pre-existing.ts',
            kind: 'modify',
            before: 'old',
            after: 'new',
          },
        ],
      },
    ]

    const replay = buildReplay(session, DEFAULT_TIMING)
    expect(replay.steps[0].conflict).toBe(false)
    expect(replay.steps[0].fsDelta?.files).toHaveLength(1)
    expect(filesAt(replay, 1).get('src/pre-existing.ts')).toBe('new')
  })

  it('seeds VirtualFs from a delta so later fallback edits apply', () => {
    const session = sessionOf([
      {
        kind: 'tool',
        id: 'e1',
        ts: 0,
        callId: 'c1',
        tool: {
          name: 'edit_file',
          path: 'src/pre.ts',
          oldString: 'missing',
          newString: 'new',
          replaceAll: false,
        },
        status: 'completed',
      },
      {
        kind: 'tool',
        id: 'e2',
        ts: 1,
        callId: 'c2',
        tool: {
          name: 'edit_file',
          path: 'src/pre.ts',
          oldString: 'new',
          newString: 'newer',
          replaceAll: false,
        },
        status: 'completed',
      },
    ])
    session.fsDeltas = [
      {
        eventId: 'e1',
        files: [{ path: 'src/pre.ts', kind: 'modify', before: 'old', after: 'new' }],
      },
    ]

    const replay = buildReplay(session, DEFAULT_TIMING)
    expect(replay.steps.map((step) => step.conflict)).toEqual([false, false])
    expect(replay.finalFiles.get('src/pre.ts')).toBe('newer')
  })

  it('treats non-empty deltas as file changes, including deletes', () => {
    const session = sessionOf([
      {
        kind: 'tool',
        id: 'e1',
        ts: 0,
        callId: 'c1',
        tool: { name: 'bash', command: 'touch src/a.ts' },
        status: 'completed',
      },
      {
        kind: 'tool',
        id: 'e2',
        ts: 1,
        callId: 'c2',
        tool: { name: 'bash', command: 'echo hi' },
        status: 'completed',
      },
      {
        kind: 'tool',
        id: 'e3',
        ts: 2,
        callId: 'c3',
        tool: { name: 'bash', command: 'rm src/a.ts' },
        status: 'completed',
      },
    ])
    session.fsDeltas = [
      {
        eventId: 'e1',
        files: [{ path: 'src/a.ts', kind: 'create', before: null, after: 'one' }],
      },
      { eventId: 'e2', files: [] },
      {
        eventId: 'e3',
        files: [{ path: 'src/a.ts', kind: 'delete', before: 'one', after: null }],
      },
    ]

    const replay = buildReplay(session, DEFAULT_TIMING)
    expect(replay.steps.map(isFileChange)).toEqual([true, false, true])
    expect(sessionChangeIndices(replay.steps)).toEqual([0, 2])
    expect(fileChangeIndices(replay.steps, 'src/a.ts')).toEqual([0, 2])
    expect(fileChangeIndices(replay.steps, 'src/other.ts')).toEqual([])
  })
})

describe('file change helpers', () => {
  it('treats only steps with fs mutations as changes', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(replay.steps.map(isFileChange)).toEqual([false, true, true, false])
  })

  it('counts patch-only steps as file changes', () => {
    const replay = buildReplay(
      sessionOf([
        { kind: 'user_message', id: 'u', ts: 0, text: 'hi' },
        {
          kind: 'tool',
          id: 'p1',
          ts: 1,
          callId: 'c1',
          status: 'completed',
          tool: { name: 'other', rawTool: 'apply_patch', raw: '*** Begin Patch' },
          patch: '@@ -1 +1 @@\n-a\n+b',
          patchChanges: [{ path: 'C:/work/src/a.ts', diff: '@@ -1 +1 @@\n-a\n+b' }],
        },
        { kind: 'assistant_message', id: 'a', ts: 2, text: 'done' },
      ]),
      DEFAULT_TIMING,
    )

    expect(replay.steps.map(isFileChange)).toEqual([false, true, false])
    expect(sessionChangeIndices(replay.steps)).toEqual([1])
    expect(fileChangeIndices(replay.steps, 'C:/work/src/a.ts')).toEqual([1])
    expect(fileChangeIndices(replay.steps, 'C:/work/src/b.ts')).toEqual([])
  })

  it('lists changes for a specific file and for the whole session', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(fileChangeIndices(replay.steps, 'src/a.ts')).toEqual([1, 2])
    expect(fileChangeIndices(replay.steps, 'src/other.ts')).toEqual([])
    expect(fileChangeIndices(replay.steps, null)).toEqual([])
    expect(sessionChangeIndices(replay.steps)).toEqual([1, 2])
  })

  it('finds previous and next changes around the active step', () => {
    const indices = [1, 4, 7]
    expect(findChangeIndex(indices, 4, -1)).toBe(1)
    expect(findChangeIndex(indices, 4, 1)).toBe(7)
    expect(findChangeIndex(indices, 2, -1)).toBe(1)
    expect(findChangeIndex(indices, 2, 1)).toBe(4)
    expect(findChangeIndex(indices, -1, 1)).toBe(1)
    expect(findChangeIndex(indices, -1, -1)).toBeNull()
    expect(findChangeIndex(indices, 1, -1)).toBeNull()
    expect(findChangeIndex(indices, 7, 1)).toBeNull()
  })

  it('does not treat read seeding as a change', () => {
    const replay = buildReplay(
      sessionOf([
        {
          kind: 'tool',
          id: 'r',
          ts: 0,
          callId: 'c0',
          tool: {
            name: 'read_file',
            path: 'src/existing.ts',
            content: 'const a = 1\n',
          },
          status: 'completed',
        },
        {
          kind: 'tool',
          id: 'e',
          ts: 1,
          callId: 'c1',
          tool: {
            name: 'edit_file',
            path: 'src/existing.ts',
            oldString: '1',
            newString: '2',
            replaceAll: false,
          },
          status: 'completed',
        },
      ]),
      DEFAULT_TIMING,
    )

    expect(sessionChangeIndices(replay.steps)).toEqual([1])
    expect(fileChangeIndices(replay.steps, 'src/existing.ts')).toEqual([1])
  })
})

describe('revealFraction', () => {
  it('reveals console output within its own window', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    const step = replay.steps[3]

    expect(isConsoleStep(step)).toBe(true)
    expect(step.revealMs).toBe(DEFAULT_TIMING.consoleRevealMs)
    expect(revealFraction(step, step.startMs - 50)).toBe(0)
    expect(revealFraction(step, step.startMs)).toBe(0)
    expect(revealFraction(step, step.startMs + step.revealMs / 2)).toBe(0.5)
    expect(revealFraction(step, step.startMs + step.revealMs)).toBe(1)
    expect(revealFraction(step, step.startMs + step.durationMs + 1000)).toBe(1)
  })

  it('matches stepFraction for non-console steps', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    const step = replay.steps[1]

    expect(isConsoleStep(step)).toBe(false)
    expect(step.revealMs).toBe(step.durationMs)

    for (const progress of [0, 0.25, 0.5, 1]) {
      const at = step.startMs + step.durationMs * progress
      expect(revealFraction(step, at)).toBe(stepFraction(step, at))
    }
  })

  it('settles immediately when the reveal budget is zero', () => {
    const [step] = buildSchedule(
      [
        {
          kind: 'tool',
          id: 'b',
          ts: 0,
          callId: 'call-b',
          tool: { name: 'bash', command: 'ls' },
          status: 'completed',
          output: 'x',
        },
      ],
      { ...DEFAULT_TIMING, consoleRevealMs: 0 },
    )

    expect(step.revealMs).toBe(0)
    expect(revealFraction(step, step.startMs)).toBe(1)
  })
})

describe('adjacentStepIndex', () => {
  const steps = ['a', 'b', 'c']

  it('moves between neighbouring steps', () => {
    expect(adjacentStepIndex(steps, 1, 1)).toBe(2)
    expect(adjacentStepIndex(steps, 1, -1)).toBe(0)
  })

  it('starts from the first step when no step is active', () => {
    expect(adjacentStepIndex(steps, -1, 1)).toBe(0)
    expect(adjacentStepIndex(steps, -1, -1)).toBeNull()
  })

  it('returns null at the boundaries', () => {
    expect(adjacentStepIndex(steps, 0, -1)).toBeNull()
    expect(adjacentStepIndex(steps, 2, 1)).toBeNull()
  })

  it('returns null for an empty step list', () => {
    expect(adjacentStepIndex([], -1, 1)).toBeNull()
  })
})

describe('read seeding', () => {
  it('seeds pre-existing files so later edits apply', () => {
    const replay = buildReplay(
      sessionOf([
        {
          kind: 'tool',
          id: 'r',
          ts: 0,
          callId: 'c0',
          tool: {
            name: 'read_file',
            path: 'src/existing.ts',
            content: 'const a = 1\n',
          },
          status: 'completed',
        },
        {
          kind: 'tool',
          id: 'e',
          ts: 1,
          callId: 'c1',
          tool: {
            name: 'edit_file',
            path: 'src/existing.ts',
            oldString: '1',
            newString: '2',
            replaceAll: false,
          },
          status: 'completed',
        },
      ]),
      DEFAULT_TIMING,
    )

    expect(replay.steps[0].seed).toMatchObject({ path: 'src/existing.ts' })
    expect(replay.steps[1].conflict).toBe(false)
    expect(filesAt(replay, 1).get('src/existing.ts')).toBe('const a = 1\n')
    expect(filesAt(replay, 2).get('src/existing.ts')).toBe('const a = 2\n')
  })
})

describe('fallback without reconstruction', () => {
  it('replays universal JSON sessions through VirtualFs', () => {
    const session = parseSessionText(
      JSON.stringify({
        id: 'generic',
        events: [
          {
            kind: 'tool',
            id: 'e1',
            ts: 1,
            tool: { name: 'write_file', path: 'src/g.ts', content: 'generic' },
            status: 'completed',
          },
        ],
      }),
    )

    expect(session.fsDeltas).toBeUndefined()
    expect(buildReplay(session, DEFAULT_TIMING).finalFiles.get('src/g.ts')).toBe('generic')
  })

  it('replays Claude Code sessions through VirtualFs', () => {
    const line = JSON.stringify({
      sessionId: 'claude',
      cwd: 'C:/work',
      type: 'assistant',
      uuid: 'a1',
      timestamp: '2026-01-01T00:00:00.000Z',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'tool-1',
            name: 'write',
            input: { filePath: 'src/c.ts', content: 'claude' },
          },
        ],
      },
    })
    const session = parseClaudeTranscript(line)

    expect(session.fsDeltas).toBeUndefined()
    expect(buildReplay(session, DEFAULT_TIMING).finalFiles.get('C:/work/src/c.ts')).toBe('claude')
  })
})

describe('demo session', () => {
  it('replays without patch conflicts', () => {
    const replay = buildReplay(createDemoSession(), DEFAULT_TIMING)
    expect(replay.steps.some((step) => step.conflict)).toBe(false)
    expect(replay.finalFiles.get('src/Counter.tsx')).toContain(
      'aria-label="increment counter"',
    )
    expect(replay.finalFiles.get('src/Counter.test.tsx')).toContain("describe('Counter'")
  })
})
