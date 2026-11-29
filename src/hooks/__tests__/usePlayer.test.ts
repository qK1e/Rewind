// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDemoSession } from '../../core/demo/demoSession'
import { buildReplay } from '../../core/engine/replay'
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
