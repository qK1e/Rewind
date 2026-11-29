import { describe, expect, it } from 'vitest'
import { createDemoSession } from '../../demo/demoSession'
import { buildReplay, type Replay } from '../../engine/replay'
import { SESSION_FORMAT_VERSION, type Session, type SessionEvent } from '../../model'
import { ReplayBuilder, toLiveUpdate } from '../replayBuilder'

function makeSession(events: SessionEvent[], id = 'live'): Session {
  return {
    version: SESSION_FORMAT_VERSION,
    id,
    source: 'generic',
    title: id,
    events,
  }
}

function writeEvent(id: string, ts: number, content: string): SessionEvent {
  return {
    kind: 'tool',
    id,
    ts,
    callId: id,
    tool: { name: 'write_file', path: 'src/a.ts', content },
    status: 'completed',
  }
}

function shape(replay: Replay) {
  return {
    steps: replay.steps.map((step) => ({
      id: step.event.id,
      startMs: step.startMs,
      durationMs: step.durationMs,
      revealMs: step.revealMs,
      fs: step.fs,
      seed: step.seed,
      conflict: step.conflict,
    })),
    totalMs: replay.totalMs,
    snapshots: replay.snapshots.map((snapshot) => ({
      at: snapshot.at,
      files: [...snapshot.files.entries()],
    })),
    finalFiles: [...replay.finalFiles.entries()],
  }
}

describe('ReplayBuilder', () => {
  it('builds the same replay as buildReplay for the demo session', () => {
    const session = createDemoSession()
    const expected = buildReplay(session)
    const actual = new ReplayBuilder(session).replay
    expect(shape(actual)).toEqual(shape(expected))
  })

  it('builds the same replay with filesystem mutations', () => {
    const session = makeSession([
      writeEvent('a', 1, 'one'),
      {
        kind: 'tool',
        id: 'b',
        ts: 2,
        callId: 'b',
        tool: { name: 'edit_file', path: 'src/a.ts', oldString: 'one', newString: 'two', replaceAll: false },
        status: 'completed',
      },
      writeEvent('c', 3, 'three'),
    ])
    const expected = buildReplay(session)
    const actual = new ReplayBuilder(session).replay
    expect(shape(actual)).toEqual(shape(expected))
  })

  it('appends new steps without rebuilding the unchanged prefix', () => {
    const first = makeSession([writeEvent('a', 1, 'one'), writeEvent('b', 2, 'two')])
    const builder = new ReplayBuilder(first)
    const initial = builder.replay
    const firstStep = initial.steps[0]

    const second = makeSession([...first.events, writeEvent('c', 3, 'three')])
    const next = builder.update(second, first.events.length)

    expect(next.steps).toHaveLength(3)
    expect(next.steps[0]).toBe(firstStep)
    expect(next.steps[2].event.id).toBe('c')
    expect(next.totalMs).toBe(buildReplay(second).totalMs)
  })

  it('rebuilds a modified suffix from the last snapshot', () => {
    const events = Array.from({ length: 100 }, (_, index) =>
      writeEvent(`e${index}`, index + 1, `content-${index}`),
    )
    const first = makeSession(events)
    const builder = new ReplayBuilder(first)
    const before = builder.replay

    const changed = [...events]
    changed[70] = writeEvent('e70', 71, 'changed-content')
    const second = makeSession(changed)
    const actual = builder.update(second, 70)
    const expected = buildReplay(second)

    expect(actual.steps.slice(0, 70).map((step) => step.startMs)).toEqual(
      before.steps.slice(0, 70).map((step) => step.startMs),
    )
    expect(shape(actual).finalFiles).toEqual(shape(expected).finalFiles)
    expect(actual.steps[70].fs?.after).toBe('changed-content')
    expect(actual.totalMs).toBe(expected.totalMs)
    expect(actual.steps.map((step) => step.event.id)).toEqual(
      expected.steps.map((step) => step.event.id),
    )
  })

  it('handles deleted events and a full rebuild from zero', () => {
    const first = makeSession([
      writeEvent('a', 1, 'one'),
      writeEvent('b', 2, 'two'),
      writeEvent('c', 3, 'three'),
    ])
    const builder = new ReplayBuilder(first)

    const shorter = makeSession([first.events[0], first.events[2]])
    const deleted = builder.update(shorter, 1)
    expect(deleted.steps.map((step) => step.event.id)).toEqual(['a', 'c'])
    expect(shape(deleted)).toEqual(shape(buildReplay(shorter)))

    const full = builder.update(first, 0)
    expect(shape(full)).toEqual(shape(buildReplay(first)))
  })

  it('converts the replay into a LiveUpdate with only the expected fields', () => {
    const session = makeSession([writeEvent('a', 1, 'one')])
    const replay = new ReplayBuilder(session).replay
    const update = toLiveUpdate(replay, 0, 123)

    expect(Object.keys(update).sort()).toEqual([
      'changedFrom',
      'diagnostics',
      'finalFiles',
      'session',
      'snapshots',
      'steps',
      'totalMs',
    ])
    expect(update.diagnostics).toEqual({ changedFrom: 0, changedEvents: 1, readAt: 123 })
    expect(update.totalMs).toBe(replay.totalMs)
  })
})