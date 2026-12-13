// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDemoSession } from '../../core/demo/demoSession'
import {
  activeStepIndex,
  buildReplay,
  stepFraction,
} from '../../core/engine/replay'
import { toLiveUpdate } from '../../core/live/replayBuilder'
import type { Session } from '../../core/model'
import { usePlayer } from '../usePlayer'

type Player = ReturnType<typeof usePlayer>

let container: HTMLDivElement
let root: Root
let player: Player

function Probe() {
  const current = usePlayer()
  useEffect(() => {
    player = current
  })
  return null
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(createElement(Probe))
  })
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
})

function loadDemo() {
  const session = createDemoSession()
  act(() => {
    player.loadSession({ session, replay: buildReplay(session) })
  })
  act(() => {
    player.pause()
  })
}

describe('usePlayer external timeline', () => {
  it('clamps both cursors to a shorter timeline and restores the session length', () => {
    loadDemo()
    const sessionTotal = player.replay?.totalMs ?? 0
    expect(sessionTotal).toBeGreaterThan(500)

    act(() => {
      player.setTimeline(500)
    })
    expect(player.totalMs).toBe(500)

    act(() => {
      player.seek(10_000)
    })
    expect(player.frontierTime).toBe(500)
    expect(player.time).toBe(500)

    act(() => {
      player.setTimeline(null)
    })
    expect(player.totalMs).toBe(sessionTotal)
  })

  it('places cursors atomically with the new timeline and keeps retro behind current', () => {
    loadDemo()

    act(() => {
      player.setTimeline(100, { current: 60, retro: 90 })
    })

    expect(player.totalMs).toBe(100)
    expect(player.frontierTime).toBe(60)
    expect(player.time).toBe(60)
  })

  it('stops playback at the external timeline boundary', async () => {
    loadDemo()

    act(() => {
      player.setTimeline(5)
      player.setSpeed(16)
      player.play()
    })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150))
    })

    expect(player.time).toBeLessThanOrEqual(5)
    expect(player.time).toBe(5)
    expect(player.playing).toBe(false)
  })
})

async function settle(ms = 150) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('usePlayer live updates', () => {
  function appendEvent(session: Session): Session {
    return {
      ...session,
      events: [
        ...session.events,
        {
          kind: 'assistant_message',
          id: 'live-added',
          ts: (session.events.at(-1)?.ts ?? 0) + 1,
          text: 'new live step',
        },
      ],
    }
  }

  it('keeps the active position while paused and exposes the new step counter', () => {
    loadDemo()
    const base = player.session as Session
    const oldTotal = player.replay?.totalMs ?? 0
    act(() => {
      player.seek(200)
      player.seekRetro(0)
    })

    const next = appendEvent(base)
    const update = toLiveUpdate(buildReplay(next), base.events.length, 1)
    act(() => {
      player.applyLiveUpdate(update)
    })

    expect(player.newSteps).toBe(1)
    expect(player.frontierTime).toBe(200)
    expect(player.time).toBe(0)
    expect(player.totalMs).toBeGreaterThan(oldTotal)

    act(() => {
      player.seekToNew()
    })
    expect(player.newSteps).toBe(0)
    expect(player.frontierTime).toBe(update.totalMs)
    expect(player.time).toBe(update.steps[base.events.length].startMs)
  })

  it('continues playback when both cursors are at the end', () => {
    const base = createDemoSession()
    act(() => {
      player.loadSession({ session: base, replay: buildReplay(base) })
    })
    expect(player.playing).toBe(true)
    const oldTotal = player.replay?.totalMs ?? 0
    act(() => {
      player.seek(oldTotal)
    })
    expect(player.frontierTime).toBe(oldTotal)

    const update = toLiveUpdate(buildReplay(appendEvent(base)), base.events.length, 1)
    act(() => {
      player.applyLiveUpdate(update)
    })

    expect(player.playing).toBe(true)
    expect(player.newSteps).toBe(0)
    expect(player.frontierTime).toBeLessThanOrEqual(oldTotal + 1)
  })

  it('does not autoplay when new steps arrive while paused at the end', () => {
    loadDemo()
    const base = player.session as Session
    const oldTotal = player.replay?.totalMs ?? 0
    act(() => {
      player.seek(oldTotal)
      player.pause()
    })

    const update = toLiveUpdate(buildReplay(appendEvent(base)), base.events.length, 1)
    act(() => {
      player.applyLiveUpdate(update)
    })

    expect(player.playing).toBe(false)
    expect(player.newSteps).toBe(1)
  })

  it('resets the counter on a new session', () => {
    loadDemo()
    const base = player.session as Session
    const update = toLiveUpdate(buildReplay(appendEvent(base)), base.events.length, 1)
    act(() => {
      player.applyLiveUpdate(update)
    })
    expect(player.newSteps).toBe(1)

    loadDemo()
    expect(player.newSteps).toBe(0)
  })
})

describe('usePlayer live end behaviour', () => {
  function tinySession(text = 'hello'): Session {
    return {
      version: 1,
      id: 'live-end',
      source: 'generic',
      title: 'live-end',
      events: [{ kind: 'user_message', id: 'first', ts: 1, text }],
    }
  }

  function load(session: Session) {
    act(() => {
      player.loadSession({ session, replay: buildReplay(session) })
      player.setSpeed(16)
    })
  }

  it('stops at the end without live mode', async () => {
    load(tinySession())
    await settle(100)
    expect(player.playing).toBe(false)
    expect(player.time).toBe(player.replay?.totalMs)
  })

  it('keeps playing at the end in live mode and resumes with new steps', async () => {
    const base = tinySession()
    load(base)
    act(() => {
      player.setLiveMode(true)
    })
    await settle(100)

    expect(player.playing).toBe(true)
    const oldTotal = player.replay?.totalMs ?? 0
    expect(player.time).toBe(oldTotal)

    const next: Session = {
      ...base,
      events: [...base.events, { kind: 'assistant_message', id: 'second', ts: 2, text: 'next' }],
    }
    act(() => {
      player.applyLiveUpdate(toLiveUpdate(buildReplay(next), base.events.length, 1))
    })
    await settle(150)

    expect(player.playing).toBe(true)
    expect(player.time).toBeGreaterThan(oldTotal)
  })

  it('stops waiting at the end when live mode is disabled', async () => {
    load(tinySession())
    act(() => {
      player.setLiveMode(true)
    })
    await settle(100)
    expect(player.playing).toBe(true)

    act(() => {
      player.setLiveMode(false)
    })
    expect(player.playing).toBe(false)
  })
})

describe('usePlayer timing mode', () => {
  it('keeps the step, speed and pause state when switching to real', () => {
    loadDemo()
    const cinematic = player.replay
    expect(cinematic).not.toBeNull()
    expect(player.timingMode).toBe('cinematic')
    expect(player.timingAvailable).toBe(true)

    const index = 2
    const source = cinematic!.steps[index]
    const time = source.startMs + source.durationMs * 0.4
    act(() => {
      player.setSpeed(8)
      player.seek(time)
    })
    expect(player.time).toBe(time)

    act(() => {
      player.setTimingMode('real')
    })

    const real = player.replay
    expect(player.timingMode).toBe('real')
    expect(player.speed).toBe(8)
    expect(player.playing).toBe(false)
    expect(real!.totalMs).not.toBe(cinematic!.totalMs)
    expect(activeStepIndex(real!.steps, player.time)).toBe(index)
    expect(stepFraction(real!.steps[index], player.time)).toBeCloseTo(0.4, 2)

    act(() => {
      player.setTimingMode('cinematic')
    })
    expect(player.timingMode).toBe('cinematic')
    expect(player.speed).toBe(8)
    expect(player.replay!.totalMs).toBe(cinematic!.totalMs)
    expect(activeStepIndex(player.replay!.steps, player.time)).toBe(index)
  })

  it('does not start playback when switching tempo', () => {
    loadDemo()
    act(() => {
      player.setTimingMode('real')
    })
    expect(player.playing).toBe(false)
  })

  it('rejects real mode without usable timestamps', () => {
    const session: Session = {
      version: 1,
      id: 'synthetic',
      source: 'generic',
      title: 'synthetic',
      events: [
        { kind: 'assistant_message', id: 'a', ts: 0, text: 'a' },
        { kind: 'assistant_message', id: 'b', ts: 1, text: 'b' },
        { kind: 'assistant_message', id: 'c', ts: 2, text: 'c' },
      ],
    }
    act(() => {
      player.loadSession({ session, replay: buildReplay(session) })
      player.pause()
    })

    expect(player.timingAvailable).toBe(false)
    act(() => {
      player.setTimingMode('real')
    })
    expect(player.timingMode).toBe('cinematic')
  })

  it('resets the tempo for another session', () => {
    loadDemo()
    act(() => {
      player.setTimingMode('real')
    })
    expect(player.timingMode).toBe('real')

    loadDemo()
    expect(player.timingMode).toBe('cinematic')
  })
})

describe('usePlayer end of timeline', () => {
  it('does not restart playback when toggled at the end', () => {
    loadDemo()
    const total = player.replay?.totalMs ?? 0
    act(() => {
      player.seek(total)
    })
    expect(player.frontierTime).toBe(total)
    expect(player.time).toBe(total)

    act(() => {
      player.toggle()
    })
    expect(player.playing).toBe(false)
    expect(player.frontierTime).toBe(total)
    expect(player.time).toBe(total)
  })

  it('restarts from the beginning only via the explicit restart', () => {
    loadDemo()
    const total = player.replay?.totalMs ?? 0
    act(() => {
      player.seek(total)
      player.toggle()
    })
    expect(player.playing).toBe(false)

    act(() => {
      player.restart()
    })
    expect(player.playing).toBe(true)
    expect(player.frontierTime).toBe(0)
    expect(player.time).toBe(0)
  })

  it('does not restart the last step in step mode', () => {
    loadDemo()
    const total = player.replay?.totalMs ?? 0
    act(() => {
      player.setTimeline(total, { current: total, retro: total }, [total])
      player.toggleStepMode()
    })
    expect(player.stepMode).toBe(true)

    act(() => {
      player.toggle()
    })
    expect(player.playing).toBe(false)
    expect(player.time).toBe(total)
    expect(player.stepMode).toBe(true)
  })

  it('resumes live waiting when toggled at the end in live mode', () => {
    loadDemo()
    const total = player.replay?.totalMs ?? 0
    act(() => {
      player.setLiveMode(true)
      player.seek(total)
    })

    act(() => {
      player.toggle()
    })
    expect(player.playing).toBe(true)
    expect(player.time).toBe(total)
  })
})

describe('usePlayer step mode', () => {
  function prepareSteps(ends: number[]) {
    act(() => {
      player.setTimeline(ends[ends.length - 1], { current: 0, retro: 0 }, ends)
      player.toggleStepMode()
      player.setSpeed(16)
    })
  }

  it('toggles only the flag and resets the mode for a new session', () => {
    loadDemo()
    expect(player.stepMode).toBe(false)

    act(() => {
      player.toggleStepMode()
    })
    expect(player.stepMode).toBe(true)
    expect(player.playing).toBe(false)

    act(() => {
      player.play()
    })
    expect(player.playing).toBe(true)

    loadDemo()
    expect(player.stepMode).toBe(false)
    expect(player.playing).toBe(false)
  })

  it('stores external step boundaries together with the timeline', () => {
    loadDemo()
    const sessionTotal = player.replay?.totalMs ?? 0

    act(() => {
      player.setTimeline(1000, { current: 40, retro: 20 }, [500, 1000])
    })
    expect(player.totalMs).toBe(1000)
    expect(player.frontierTime).toBe(40)
    expect(player.time).toBe(20)

    act(() => {
      player.setTimeline(null)
    })
    expect(player.totalMs).toBe(sessionTotal)
  })

  it('stops at the end of a step and plays the next one on demand', async () => {
    loadDemo()
    prepareSteps([300, 700, 1000])

    act(() => {
      player.play()
    })
    await settle()

    expect(player.playing).toBe(false)
    expect(player.time).toBe(299)

    act(() => {
      player.play()
    })
    await settle()

    expect(player.playing).toBe(false)
    expect(player.time).toBe(699)

    act(() => {
      player.play()
    })
    await settle()

    expect(player.playing).toBe(false)
    expect(player.time).toBe(1000)
  })

  it('pauses and clears the step target on manual navigation', async () => {
    loadDemo()
    prepareSteps([300, 700])

    act(() => {
      player.play()
      player.seekStep(0)
    })
    expect(player.playing).toBe(false)

    await settle()
    expect(player.time).toBe(0)

    act(() => {
      player.play()
    })
    await settle()

    expect(player.playing).toBe(false)
    expect(player.time).toBe(299)
  })
})
