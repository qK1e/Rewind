import { describe, expect, it } from 'vitest'
import {
  activeStepIndex,
  buildReplay,
  filesAt,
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
