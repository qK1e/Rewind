import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import { isConsoleStep, revealFraction } from '../core/engine/replay'
import type { SessionEvent } from '../core/model'
import { isNearBottom, scrollToBottom } from '../lib/scroll'
import { windowRange } from '../lib/windowRange'
import { ChatRow } from './ChatRow'

const WINDOW_THRESHOLD = 150
const WINDOW_OVERSCAN = 40
const CHAT_GAP = 8
const FALLBACK_ROW_HEIGHT = 54

function estimateRowHeight(event: SessionEvent | undefined): number {
  if (!event) return FALLBACK_ROW_HEIGHT
  if (event.kind === 'tool') return event.output ? 120 : 34
  if (event.kind === 'reasoning') return 44
  return FALLBACK_ROW_HEIGHT
}

interface ChatPanelProps {
  steps: ReplayStep[]
  activeIndex: number
  visibleIndex: number
  time: number
  playing: boolean
  onStepSelect: (index: number) => void
  stepJumpToken: number
}

interface PendingMeasurement {
  id: string
  height: number
  element: HTMLElement
}

export function ChatPanel({
  steps,
  activeIndex,
  visibleIndex,
  time,
  playing,
  onStepSelect,
  stepJumpToken,
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const outputRef = useRef<HTMLPreElement>(null)
  const outputStickRef = useRef(true)

  const heightsRef = useRef<Map<string, number>>(new Map())
  const pendingRef = useRef<Map<number, PendingMeasurement>>(new Map())
  const frameRef = useRef<number | null>(null)
  const [measuredHeights, setMeasuredHeights] = useState<Map<number, number>>(
    () => new Map(),
  )
  const [viewportHeight, setViewportHeight] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)

  const stepsRef = useRef(steps)
  const activeIndexRef = useRef(activeIndex)
  const onStepSelectRef = useRef(onStepSelect)

  useLayoutEffect(() => {
    stepsRef.current = steps
    activeIndexRef.current = activeIndex
    onStepSelectRef.current = onStepSelect
  }, [steps, activeIndex, onStepSelect])

  const visibleCount = visibleIndex + 1
  const hasVisibleRows = visibleIndex >= 0

  const handleScroll = useCallback(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    stickRef.current = isNearBottom(scroll)
    setScrollTop(scroll.scrollTop)
  }, [])

  const handleOutputScroll = useCallback(() => {
    const output = outputRef.current
    if (output) outputStickRef.current = isNearBottom(output)
  }, [])

  const handleStepSelect = useCallback((index: number) => {
    if (index === activeIndexRef.current) return
    stickRef.current = false
    outputStickRef.current = false
    onStepSelectRef.current(index)
  }, [])

  const handleMeasure = useCallback(
    (id: string, index: number, height: number, element: HTMLElement) => {
      if (!Number.isFinite(height) || height <= 0) return
      const previous = heightsRef.current.get(id)
      if (previous !== undefined && Math.abs(previous - height) < 0.5) return
      pendingRef.current.set(index, { id, height, element })
      if (frameRef.current !== null) return
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null
        const pending = pendingRef.current
        if (pending.size === 0) return
        const scroll = scrollRef.current
        let delta = 0
        const measured: Array<[number, number]> = []
        for (const [rowIndex, measurement] of pending) {
          const known = heightsRef.current.get(measurement.id)
          const before =
            known ?? estimateRowHeight(stepsRef.current[rowIndex]?.event)
          heightsRef.current.set(measurement.id, measurement.height)
          measured.push([rowIndex, measurement.height])
          if (!scroll || stickRef.current) continue
          if (!measurement.element.isConnected) continue
          const rowRect = measurement.element.getBoundingClientRect()
          const scrollRect = scroll.getBoundingClientRect()
          const rowTop = rowRect.top - scrollRect.top + scroll.scrollTop
          if (rowTop + measurement.height > scroll.scrollTop) continue
          delta += measurement.height - before
        }
        pending.clear()
        if (measured.length > 0) {
          setMeasuredHeights((previous) => {
            const next = new Map(previous)
            for (const [rowIndex, height] of measured) next.set(rowIndex, height)
            return next
          })
        }
        if (delta !== 0 && scroll) {
          scroll.scrollTop += delta
          setScrollTop(scroll.scrollTop)
        }
      })
    },
    [],
  )

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!hasVisibleRows) return
    const scroll = scrollRef.current
    if (!scroll) return
    const update = () => setViewportHeight(scroll.clientHeight)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [hasVisibleRows])

  const range = useMemo(() => {
    if (!hasVisibleRows) return null
    if (visibleCount < WINDOW_THRESHOLD) return null
    return windowRange({
      count: visibleCount,
      scrollTop,
      viewport: viewportHeight,
      estimate: (index) => estimateRowHeight(steps[index]?.event),
      overscan: WINDOW_OVERSCAN,
      measured: measuredHeights,
    })
  }, [hasVisibleRows, visibleCount, scrollTop, viewportHeight, measuredHeights, steps])

  useLayoutEffect(() => {
    outputStickRef.current = true
  }, [activeIndex])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (scroll && stickRef.current) scrollToBottom(scroll)
    const output = outputRef.current
    if (output && outputStickRef.current) scrollToBottom(output)
  }, [steps, activeIndex, time, measuredHeights, viewportHeight])

  const rowOffset = useCallback((index: number) => {
    const scroll = scrollRef.current
    const padding = scroll
      ? Number.parseFloat(getComputedStyle(scroll).paddingTop) || 0
      : 0
    let offset = padding
    for (let row = 0; row < index; row += 1) {
      const step = stepsRef.current[row]
      const id = step?.event.id
      const height = id ? heightsRef.current.get(id) : undefined
      offset += height ?? estimateRowHeight(step?.event)
      offset += CHAT_GAP
    }
    return offset
  }, [])

  useLayoutEffect(() => {
    if (stepJumpToken === 0) return
    const scroll = scrollRef.current
    if (!scroll) return
    const index = activeIndexRef.current
    if (index < 0) return
    const row = scroll.querySelector<HTMLElement>(`[data-step-index="${index}"]`)
    if (row) {
      row.scrollIntoView({ block: 'nearest' })
      setScrollTop(scroll.scrollTop)
      return
    }
    const step = stepsRef.current[index]
    const height = step
      ? (heightsRef.current.get(step.event.id) ?? estimateRowHeight(step.event))
      : 0
    const top = rowOffset(index)
    const current = scroll.scrollTop
    const viewport = scroll.clientHeight
    let target: number | null = null
    if (top < current) target = top
    else if (top + height > current + viewport) target = top + height - viewport
    if (target === null) return
    scroll.scrollTop = target
    setScrollTop(target)
  }, [stepJumpToken, rowOffset])

  if (visibleIndex < 0) {
    return (
      <div className="chat-panel">
        <div className="panel-title">Диалог</div>
        <p className="empty-hint">Нажмите Play, чтобы начать.</p>
      </div>
    )
  }

  const renderRow = (index: number) => {
    const step = steps[index]
    if (!step) return null
    const isActive = index === activeIndex
    const rawFraction = isActive ? revealFraction(step, time) : 1
    const fraction =
      isActive && !playing && (rawFraction === 0 || isConsoleStep(step))
        ? 1
        : rawFraction
    return (
      <ChatRow
        key={step.event.id}
        index={index}
        event={step.event}
        conflict={step.conflict}
        isActive={isActive}
        fraction={fraction}
        onSelect={handleStepSelect}
        onMeasure={range ? handleMeasure : undefined}
        outputRef={isActive ? outputRef : undefined}
        onOutputScroll={isActive ? handleOutputScroll : undefined}
      />
    )
  }

  const topSpacer =
    range && range.start > 0 ? range.offsetTop + range.start * CHAT_GAP : 0
  const bottomSpacer =
    range && range.end < visibleCount
      ? range.offsetBottom + (visibleCount - range.end) * CHAT_GAP
      : 0

  return (
    <div className="chat-panel">
      <div className="panel-title">Диалог</div>
      <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll} data-testid="chat-scroll">
        {range ? (
          <>
            {topSpacer > 0 ? (
              <div
                className="chat-spacer chat-spacer-top"
                style={{ height: topSpacer }}
                aria-hidden="true"
              />
            ) : null}
            {Array.from({ length: range.end - range.start }, (_, offset) =>
              renderRow(range.start + offset),
            )}
            {bottomSpacer > 0 ? (
              <div
                className="chat-spacer chat-spacer-bottom"
                style={{ height: bottomSpacer }}
                aria-hidden="true"
              />
            ) : null}
          </>
        ) : (
          Array.from({ length: visibleCount }, (_, index) => renderRow(index))
        )}
      </div>
    </div>
  )
}
