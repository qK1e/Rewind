import { describe, expect, it } from 'vitest'
import {
  activeStepIndex,
  adjacentStepIndex,
  buildReplay,
  fileChangeIndices,
  filesAt,
  findChangeIndex,
  isFileChange,
  sessionChangeIndices,
  type Replay,
} from '../engine/replay'
import { DEFAULT_TIMING } from '../engine/timing'
import { createDemoSession } from '../demo/demoSession'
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

describe('file change helpers', () => {
  it('treats only steps with fs mutations as changes', () => {
    const replay = buildReplay(sampleSession(), DEFAULT_TIMING)
    expect(replay.steps.map(isFileChange)).toEqual([false, true, true, false])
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
