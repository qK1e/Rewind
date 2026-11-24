import { useCallback, useEffect, useRef, useState } from 'react'
import { buildReplay, type Replay } from '../core/engine/replay'
import type { Session } from '../core/model'

export function usePlayer() {
  const [session, setSession] = useState<Session | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeedState] = useState(1)

  const timeRef = useRef(0)
  const speedRef = useRef(1)

  const loadSession = useCallback((next: Session) => {
    const nextReplay = buildReplay(next)
    timeRef.current = 0
    setSession(next)
    setReplay(nextReplay)
    setTime(0)
    setPlaying(nextReplay.totalMs > 0)
  }, [])

  const seek = useCallback((value: number) => {
    const bounded = Math.max(0, value)
    timeRef.current = bounded
    setTime(bounded)
  }, [])

  const play = useCallback(() => {
    setPlaying(true)
  }, [])

  const pause = useCallback(() => {
    setPlaying(false)
  }, [])

  const toggle = useCallback(() => {
    setPlaying((current) => {
      if (!current && replay && timeRef.current >= replay.totalMs) {
        timeRef.current = 0
        setTime(0)
      }
      return !current
    })
  }, [replay])

  const setSpeed = useCallback((value: number) => {
    speedRef.current = value
    setSpeedState(value)
  }, [])

  const restart = useCallback(() => {
    timeRef.current = 0
    setTime(0)
    setPlaying(true)
  }, [])

  useEffect(() => {
    if (!playing || !replay) return

    let frame = 0
    let previous = performance.now()
    const total = replay.totalMs

    const tick = (now: number) => {
      const delta = now - previous
      previous = now
      const next = timeRef.current + delta * speedRef.current

      if (next >= total) {
        timeRef.current = total
        setTime(total)
        setPlaying(false)
        return
      }

      timeRef.current = next
      setTime(next)
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, replay])

  return {
    session,
    replay,
    time,
    totalMs: replay?.totalMs ?? 0,
    playing,
    speed,
    loadSession,
    play,
    pause,
    toggle,
    seek,
    setSpeed,
    restart,
  }
}
