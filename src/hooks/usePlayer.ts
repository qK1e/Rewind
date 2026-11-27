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

function clampCursors(cursors: TimelineCursors, total: number): TimelineCursors {
  const current = Math.max(0, Math.min(cursors.current, total))
  const retro = Math.min(Math.max(0, cursors.retro), current)
  return { current, retro }
}

export function usePlayer() {
  const [session, setSession] = useState<Session | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  // Активная точка: определяет, какой шаг подсвечен и какое состояние показывать.
  const [time, setTime] = useState(0)
  // Граница появления: определяет, какие блоки диалога уже существуют.
  const [frontierTime, setFrontierTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeedState] = useState(1)
  // Внешняя шкала воспроизведения (например, сжатый таймлайн правок).
  const [timelineMs, setTimelineMs] = useState<number | null>(null)

  const cursorsRef = useRef<TimelineCursors>({ current: 0, retro: 0 })
  const speedRef = useRef(1)
  const replayRef = useRef<Replay | null>(null)
  const totalRef = useRef(0)

  const totalMs = timelineMs ?? replay?.totalMs ?? 0

  const applyCursors = useCallback((next: TimelineCursors) => {
    cursorsRef.current = next
    setFrontierTime(next.current)
    setTime(next.retro)
  }, [])

  const loadSession = useCallback((prepared: PreparedSession) => {
    cursorsRef.current = { current: 0, retro: 0 }
    replayRef.current = prepared.replay
    totalRef.current = prepared.replay.totalMs
    setTimelineMs(null)
    setSession(prepared.session)
    setReplay(prepared.replay)
    setTime(0)
    setFrontierTime(0)
    setPlaying(prepared.replay.totalMs > 0)
  }, [])

  /**
   * Задаёт длительность шкалы воспроизведения. `null` возвращает длительность
   * сессии. Необязательные курсоры ставятся атомарно с новой шкалой.
   */
  const setTimeline = useCallback(
    (value: number | null, cursors?: TimelineCursors) => {
      const total = value ?? replayRef.current?.totalMs ?? 0
      totalRef.current = total
      setTimelineMs(value)
      applyCursors(clampCursors(cursors ?? cursorsRef.current, total))
    },
    [applyCursors],
  )

  /** Перемотка текущего ползунка (границы появления блоков). */
  const seek = useCallback(
    (value: number) => {
      applyCursors(moveCurrent(cursorsRef.current, value, totalRef.current))
    },
    [applyCursors],
  )

  /** Перемотка ретроспективного ползунка (активности) без выхода за текущий. */
  const seekRetro = useCallback(
    (value: number) => {
      applyCursors(moveRetro(cursorsRef.current, value, totalRef.current))
    },
    [applyCursors],
  )

  /** Переход к шагу: делает его активным и при необходимости показывает его. */
  const seekActive = useCallback(
    (value: number) => {
      applyCursors(activate(cursorsRef.current, value, totalRef.current))
    },
    [applyCursors],
  )

  /** Переход по шагам: оба ползунка встают на начало выбранного шага. */
  const seekStep = useCallback(
    (value: number) => {
      applyCursors(seekTo(value, totalRef.current))
    },
    [applyCursors],
  )

  const play = useCallback(() => {
    setPlaying(true)
  }, [])

  const pause = useCallback(() => {
    setPlaying(false)
  }, [])

  const toggle = useCallback(() => {
    setPlaying((current) => {
      if (!current && replayRef.current && cursorsRef.current.retro >= totalRef.current) {
        applyCursors({ current: 0, retro: 0 })
      }
      return !current
    })
  }, [applyCursors])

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

    const tick = (now: number) => {
      const delta = now - previous
      previous = now
      const total = totalRef.current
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
    setTimeline,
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
