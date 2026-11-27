import { useCallback, useEffect, useRef, useState } from 'react'
import type { Replay } from '../core/engine/replay'
import type { Session } from '../core/model'
import type { PreparedSession } from '../core/pipeline/protocol'
import {
  activate,
  advance,
  moveCurrent,
  moveRetro,
  seekTo,
  type TimelineCursors,
} from '../lib/timeline'

export function usePlayer() {
  const [session, setSession] = useState<Session | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  // Активная точка: определяет, какой шаг подсвечен и какое состояние показывать.
  const [time, setTime] = useState(0)
  // Граница появления: определяет, какие блоки диалога уже существуют.
  const [frontierTime, setFrontierTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeedState] = useState(1)

  const cursorsRef = useRef<TimelineCursors>({ current: 0, retro: 0 })
  const speedRef = useRef(1)

  const totalMs = replay?.totalMs ?? 0

  const applyCursors = useCallback((next: TimelineCursors) => {
    cursorsRef.current = next
    setFrontierTime(next.current)
    setTime(next.retro)
  }, [])

  const loadSession = useCallback((prepared: PreparedSession) => {
    cursorsRef.current = { current: 0, retro: 0 }
    setSession(prepared.session)
    setReplay(prepared.replay)
    setTime(0)
    setFrontierTime(0)
    setPlaying(prepared.replay.totalMs > 0)
  }, [])

  /** Перемотка текущего ползунка (границы появления блоков). */
  const seek = useCallback(
    (value: number) => {
      applyCursors(moveCurrent(cursorsRef.current, value, totalMs))
    },
    [applyCursors, totalMs],
  )

  /** Перемотка ретроспективного ползунка (активности) без выхода за текущий. */
  const seekRetro = useCallback(
    (value: number) => {
      applyCursors(moveRetro(cursorsRef.current, value, totalMs))
    },
    [applyCursors, totalMs],
  )

  /** Переход к шагу: делает его активным и при необходимости показывает его. */
  const seekActive = useCallback(
    (value: number) => {
      applyCursors(activate(cursorsRef.current, value, totalMs))
    },
    [applyCursors, totalMs],
  )

  /** Переход по шагам: оба ползунка встают на начало выбранного шага. */
  const seekStep = useCallback(
    (value: number) => {
      applyCursors(seekTo(value, totalMs))
    },
    [applyCursors, totalMs],
  )

  const play = useCallback(() => {
    setPlaying(true)
  }, [])

  const pause = useCallback(() => {
    setPlaying(false)
  }, [])

  const toggle = useCallback(() => {
    setPlaying((current) => {
      if (!current && replay && cursorsRef.current.retro >= replay.totalMs) {
        applyCursors({ current: 0, retro: 0 })
      }
      return !current
    })
  }, [replay, applyCursors])

  const setSpeed = useCallback((value: number) => {
    speedRef.current = value
    setSpeedState(value)
  }, [])

  const restart = useCallback(() => {
    applyCursors({ current: 0, retro: 0 })
    setPlaying(true)
  }, [applyCursors])

  useEffect(() => {
    if (!playing || !replay) return

    let frame = 0
    let previous = performance.now()
    const total = replay.totalMs

    const tick = (now: number) => {
      const delta = now - previous
      previous = now
      const next = cursorsRef.current.retro + delta * speedRef.current

      if (next >= total) {
        applyCursors({ current: total, retro: total })
        setPlaying(false)
        return
      }

      applyCursors(advance(cursorsRef.current, next, total))
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, replay, applyCursors])

  return {
    session,
    replay,
    time,
    frontierTime,
    totalMs,
    playing,
    speed,
    loadSession,
    play,
    pause,
    toggle,
    seek,
    seekRetro,
    seekActive,
    seekStep,
    setSpeed,
    restart,
  }
}
