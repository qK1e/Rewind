import { useCallback, useEffect, useRef, useState } from 'react'
import { retimePosition, retimeReplay, type Replay } from '../core/engine/replay'
import { DEFAULT_TIMING, hasUsableTimestamps, type TimingMode } from '../core/engine/timing'
import type { LiveUpdate } from '../core/live/types'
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
  // Темп: постепенная печать (`cinematic`) или timestamp'ы источника (`real`).
  const [timingMode, setTimingModeState] = useState<TimingMode>('cinematic')
  // Доступен ли `real`: у источника должны быть пригодные timestamp'ы.
  const [timingAvailable, setTimingAvailable] = useState(false)
  // Сколько шагов пришло live-обновлением вне активной позиции.
  const [newSteps, setNewSteps] = useState(0)

  const cursorsRef = useRef<TimelineCursors>({ current: 0, retro: 0 })
  const speedRef = useRef(1)
  const timingModeRef = useRef<TimingMode>('cinematic')
  const replayRef = useRef<Replay | null>(null)
  const totalRef = useRef(0)
  const stepModeRef = useRef(false)
  const playingRef = useRef(false)
  const liveModeRef = useRef(false)
  const timelineMsRef = useRef<number | null>(null)
  const newStartRef = useRef<number | null>(null)
  // Границы шагов текущей шкалы: обычного таймлайна или внешнего (правки).
  const stepEndsRef = useRef<readonly number[]>([])
  // Граница шага, на которой должен остановиться текущий запуск.
  const stepTargetRef = useRef<number | null>(null)

  const totalMs = timelineMs ?? replay?.totalMs ?? 0

  /** Включает режим живого слежения: конец таймлайна не останавливает playback. */
  const setLiveMode = useCallback((active: boolean) => {
    liveModeRef.current = active
    if (!active && playingRef.current && cursorsRef.current.retro >= totalRef.current) {
      setPlaying(false)
    }
  }, [])

  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  useEffect(() => {
    timelineMsRef.current = timelineMs
  }, [timelineMs])

  const applyCursors = useCallback((next: TimelineCursors) => {
    cursorsRef.current = next
    setFrontierTime(next.current)
    setTime(next.retro)
  }, [])

  const loadSession = useCallback((prepared: PreparedSession) => {
    const usableTimestamps = hasUsableTimestamps(prepared.session)
    cursorsRef.current = { current: 0, retro: 0 }
    replayRef.current = prepared.replay
    totalRef.current = prepared.replay.totalMs
    stepModeRef.current = false
    stepTargetRef.current = null
    stepEndsRef.current = sessionStepEnds(prepared.replay)
    timelineMsRef.current = null
    newStartRef.current = null
    timingModeRef.current = 'cinematic'
    setTimelineMs(null)
    setSession(prepared.session)
    setReplay(prepared.replay)
    setStepMode(false)
    setTimingModeState('cinematic')
    setTimingAvailable(usableTimestamps)
    setTime(0)
    setFrontierTime(0)
    setNewSteps(0)
    setPlaying(prepared.replay.totalMs > 0)
  }, [])

  /**
   * Применяет live-обновление без перезагрузки: сохраняет курсоры, скорость и
   * выбранный файл (последний живёт в App). В конце таймлайна воспроизведение
   * продолжается, иначе активная позиция остаётся на месте.
   */
  const applyLiveUpdate = useCallback(
    (update: LiveUpdate) => {
      const previousReplay = replayRef.current
      const previousCount = previousReplay?.steps.length ?? 0
      const oldTotal = previousReplay?.totalMs ?? 0
      const atEnd =
        cursorsRef.current.current >= oldTotal && cursorsRef.current.retro >= oldTotal
      const usableTimestamps = hasUsableTimestamps(update.session)
      // Live-обновление всегда приходит в синтетическом темпе: в реальном
      // режиме пересобираем его расписание, чтобы не сбросить выбор темпа.
      const mode: TimingMode =
        timingModeRef.current === 'real' && usableTimestamps ? 'real' : 'cinematic'
      const rawReplay: Replay = {
        session: update.session,
        steps: update.steps,
        snapshots: update.snapshots,
        totalMs: update.totalMs,
        finalFiles: update.finalFiles,
      }
      const nextReplay =
        mode === 'real' ? retimeReplay(rawReplay, { ...DEFAULT_TIMING, mode }) : rawReplay

      if (mode !== timingModeRef.current) {
        timingModeRef.current = mode
        setTimingModeState(mode)
      }
      setTimingAvailable(usableTimestamps)
      replayRef.current = nextReplay
      setSession(update.session)
      setReplay(nextReplay)

      if (timelineMsRef.current === null) {
        totalRef.current = nextReplay.totalMs
        stepEndsRef.current = sessionStepEnds(nextReplay)
      }

      const continues = playingRef.current && atEnd
      if (continues) {
        const boundary = Math.min(oldTotal, totalRef.current)
        applyCursors({ current: boundary, retro: boundary })
        newStartRef.current = null
        setNewSteps(0)
      } else {
        applyCursors(clampCursors(cursorsRef.current, totalRef.current))
        const added = Math.max(0, nextReplay.steps.length - previousCount)
        if (added > 0) {
          if (newStartRef.current === null) {
            newStartRef.current =
              nextReplay.steps[previousCount]?.startMs ?? nextReplay.totalMs
          }
          setNewSteps((count) => count + added)
        }
      }
    },
    [applyCursors],
  )

  /** Переход к первому шагу, пришедшему после активной позиции. */
  const seekToNew = useCallback(() => {
    const start = newStartRef.current
    if (start === null) return
    const total = totalRef.current
    if (timelineMsRef.current === null) {
      // Показываем все новые блоки, а активным делаем первый из них.
      applyCursors({ current: total, retro: Math.min(start, total) })
    } else {
      applyCursors({ current: total, retro: total })
    }
    stepTargetRef.current = null
    setPlaying(false)
    newStartRef.current = null
    setNewSteps(0)
  }, [applyCursors])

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
      timelineMsRef.current = value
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
    // Конец таймлайна — это не повод запускать сессию заново: пробел и ▶ не
    // сбрасывают курсоры. Запуск с начала остаётся только у явного `restart`.
    // В live-режиме конец — это ожидание новых шагов, поэтому продолжаем.
    if (
      !liveModeRef.current &&
      totalRef.current > 0 &&
      cursorsRef.current.retro >= totalRef.current
    ) {
      return
    }
    startPlayback()
  }, [playing, pause, startPlayback])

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

  /**
   * Переключает темп без перезапуска: расписание пересобирается, а курсоры
   * переносятся на тот же шаг с той же долей. Скорость, воспроизведение и
   * выбранный файл не меняются.
   */
  const setTimingMode = useCallback(
    (mode: TimingMode) => {
      const current = replayRef.current
      if (!current || mode === timingModeRef.current) return
      if (mode === 'real' && !hasUsableTimestamps(current.session)) return

      const next = retimeReplay(current, { ...DEFAULT_TIMING, mode })
      const currentCursor = retimePosition(current, next, cursorsRef.current.current)
      const retroCursor = retimePosition(current, next, cursorsRef.current.retro)

      timingModeRef.current = mode
      replayRef.current = next
      setTimingModeState(mode)
      setReplay(next)

      if (timelineMsRef.current === null) {
        totalRef.current = next.totalMs
        stepEndsRef.current = sessionStepEnds(next)
        applyCursors(
          clampCursors({ current: currentCursor, retro: retroCursor }, next.totalMs),
        )
        if (stepModeRef.current && playingRef.current) {
          const target = stepTargetAt(stepEndsRef.current, cursorsRef.current.retro)
          stepTargetRef.current = target ? target.end : totalRef.current
        }
      }
    },
    [applyCursors],
  )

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
        // В live-режиме конец — это ожидание: не останавливаем playback и не
        // крутим кадры вхолостую. Новый replay перезапустит этот эффект.
        if (liveModeRef.current) return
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
    timingMode,
    timingAvailable,
    newSteps,
    loadSession,
    applyLiveUpdate,
    seekToNew,
    setLiveMode,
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
    setTimingMode,
    restart,
  }
}
