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
  stepTargetAt,
  STEP_END_EPSILON_MS,
  type TimelineCursors,
} from '../lib/timeline'

function clampCursors(cursors: TimelineCursors, total: number): TimelineCursors {
  const current = Math.max(0, Math.min(cursors.current, total))
  const retro = Math.min(Math.max(0, cursors.retro), current)
  return { current, retro }
}

/** Границы шагов обычного таймлайна: конец каждого шага является началом следующего. */
function sessionStepEnds(replay: Replay | null): number[] {
  return replay ? replay.steps.map((step) => step.startMs + step.durationMs) : []
}

/** Позиция остановки на границе шага: за миллисекунду до конца, кроме конца таймлайна. */
function stepStop(target: number, total: number): number {
  if (target >= total) return total
  return Math.max(0, target - STEP_END_EPSILON_MS)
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
  // Пошаговый режим: воспроизведение останавливается в конце каждого шага.
  const [stepMode, setStepMode] = useState(false)

  const cursorsRef = useRef<TimelineCursors>({ current: 0, retro: 0 })
  const speedRef = useRef(1)
  const replayRef = useRef<Replay | null>(null)
  const totalRef = useRef(0)
  const stepModeRef = useRef(false)
  // Границы шагов текущей шкалы: обычного таймлайна или внешнего (правки).
  const stepEndsRef = useRef<readonly number[]>([])
  // Граница шага, на которой должен остановиться текущий запуск.
  const stepTargetRef = useRef<number | null>(null)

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
    stepModeRef.current = false
    stepTargetRef.current = null
    stepEndsRef.current = sessionStepEnds(prepared.replay)
    setTimelineMs(null)
    setSession(prepared.session)
    setReplay(prepared.replay)
    setStepMode(false)
    setTime(0)
    setFrontierTime(0)
    setPlaying(prepared.replay.totalMs > 0)
  }, [])

  /** Пошаговое воспроизведение прерывается ручной навигацией. */
  const stopStepTarget = useCallback(() => {
    if (!stepModeRef.current) return
    stepTargetRef.current = null
    setPlaying(false)
  }, [])

  /**
   * Задаёт длительность шкалы воспроизведения. `null` возвращает длительность
   * сессии. Необязательные курсоры и границы шагов ставятся атомарно с новой
   * шкалой: без `stepEnds` остаются границы обычного таймлайна.
   */
  const setTimeline = useCallback(
    (value: number | null, cursors?: TimelineCursors, stepEnds?: readonly number[]) => {
      const total = value ?? replayRef.current?.totalMs ?? 0
      const sessionEnds = sessionStepEnds(replayRef.current)
      totalRef.current = total
      stepEndsRef.current = value === null ? sessionEnds : (stepEnds ?? sessionEnds)
      setTimelineMs(value)
      applyCursors(clampCursors(cursors ?? cursorsRef.current, total))
      stopStepTarget()
    },
    [applyCursors, stopStepTarget],
  )

  /** Перемотка текущего ползунка (границы появления блоков). */
  const seek = useCallback(
    (value: number) => {
      applyCursors(moveCurrent(cursorsRef.current, value, totalRef.current))
      stopStepTarget()
    },
    [applyCursors, stopStepTarget],
  )

  /** Перемотка ретроспективного ползунка (активности) без выхода за текущий. */
  const seekRetro = useCallback(
    (value: number) => {
      applyCursors(moveRetro(cursorsRef.current, value, totalRef.current))
      stopStepTarget()
    },
    [applyCursors, stopStepTarget],
  )

  /** Переход к шагу: делает его активным и при необходимости показывает его. */
  const seekActive = useCallback(
    (value: number) => {
      applyCursors(activate(cursorsRef.current, value, totalRef.current))
      stopStepTarget()
    },
    [applyCursors, stopStepTarget],
  )

  /** Переход по шагам: оба ползунка встают на начало выбранного шага. */
  const seekStep = useCallback(
    (value: number) => {
      applyCursors(seekTo(value, totalRef.current))
      stopStepTarget()
    },
    [applyCursors, stopStepTarget],
  )

  const startPlayback = useCallback(() => {
    stepTargetRef.current = null

    if (stepModeRef.current) {
      const total = totalRef.current
      const retro = cursorsRef.current.retro
      const target = stepTargetAt(stepEndsRef.current, retro)
      if (target) {
        if (target.start > retro) applyCursors(seekTo(target.start, total))
        stepTargetRef.current = target.end
      } else {
        // Последний шаг: следующий ▶ после остановки перезапустит сессию.
        stepTargetRef.current = total
      }
    }

    setPlaying(true)
  }, [applyCursors])

  const play = startPlayback

  const pause = useCallback(() => {
    stepTargetRef.current = null
    setPlaying(false)
  }, [])

  const toggle = useCallback(() => {
    if (playing) {
      pause()
      return
    }
    if (replayRef.current && cursorsRef.current.retro >= totalRef.current) {
      applyCursors({ current: 0, retro: 0 })
    }
    startPlayback()
  }, [playing, pause, startPlayback, applyCursors])

  const toggleStepMode = useCallback(() => {
    const next = !stepModeRef.current
    stepModeRef.current = next
    stepTargetRef.current = null
    setStepMode(next)
    setPlaying(false)
  }, [])

  const setSpeed = useCallback((value: number) => {
    speedRef.current = value
    setSpeedState(value)
  }, [])

  const restart = useCallback(() => {
    applyCursors({ current: 0, retro: 0 })
    startPlayback()
  }, [applyCursors, startPlayback])

  useEffect(() => {
    if (!playing || !replay) return

    let frame = 0
    let previous = performance.now()

    const tick = (now: number) => {
      const delta = now - previous
      previous = now
      const total = totalRef.current
      const next = cursorsRef.current.retro + delta * speedRef.current
      const target = stepTargetRef.current

      if (stepModeRef.current && target === null) {
        setPlaying(false)
        return
      }

      if (target !== null) {
        const stop = stepStop(target, total)
        if (next >= stop) {
          applyCursors(advance(cursorsRef.current, stop, total))
          stepTargetRef.current = null
          setPlaying(false)
          return
        }
        applyCursors(advance(cursorsRef.current, next, total))
        frame = requestAnimationFrame(tick)
        return
      }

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
    stepMode,
    loadSession,
    setTimeline,
    play,
    pause,
    toggle,
    toggleStepMode,
    seek,
    seekRetro,
    seekActive,
    seekStep,
    setSpeed,
    restart,
  }
}
