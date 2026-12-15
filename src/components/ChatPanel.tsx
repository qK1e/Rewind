import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import { isConsoleStep, revealFraction } from '../core/engine/replay'
import type {
  Comment,
  Note,
  NoteTarget,
  SessionEvent,
  SessionModelSwitch,
} from '../core/model'
import { isNearBottom, scrollToBottom } from '../lib/scroll'
import { windowRange } from '../lib/windowRange'
import { BlockFocusModal } from './BlockFocusModal'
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

export interface DialogueRow {
  /** Индекс шага в исходном `Replay`. */
  index: number
  step: ReplayStep
}

interface ChatPanelProps {
  rows: DialogueRow[]
  activeIndex: number
  visibleCount: number
  time: number
  playing: boolean
  emptyHint?: string
  highlightQuery?: string
  highlightPhrase?: boolean
  notes?: readonly Note[]
  noteReadOnly?: boolean
  noteLimitReached?: boolean
  onSaveNote?: (eventId: string, noteId: string | null, text: string) => void
  onDeleteNote?: (noteId: string) => void
  comments?: readonly Comment[]
  canComment?: boolean
  commentLimitReached?: boolean
  commentAuthor?: string
  onCommentAuthorChange?: (value: string) => void
  onAddComment?: (target: NoteTarget, text: string) => Promise<unknown>
  onStepSelect: (index: number) => void
  onNavigateStep?: (index: number) => boolean
  onTogglePlay?: () => void
  onPause: () => void
  onPlay: () => void
  stepJumpToken: number
  /** Меняется при открытии другой сессии: тогда следование начинается с низа. */
  resetToken?: number
  newSteps?: number
  onSeekToNew?: () => void
  /** Рабочее пространство сессии для сокращения путей в tool-карточках. */
  workspace?: string
  /** Сокращать ли пути в заголовке tool-карточки. */
  shortenPaths?: boolean
  /** Метки переключения модели, привязанные к индексу шага. */
  modelMarkers?: ReadonlyMap<number, SessionModelSwitch[]>
}

interface PendingMeasurement {
  id: string
  height: number
  element: HTMLElement
}

export function ChatPanel({
  rows,
  activeIndex,
  visibleCount,
  time,
  playing,
  emptyHint = 'Нажмите Play, чтобы начать.',
  highlightQuery,
  highlightPhrase = false,
  notes,
  noteReadOnly = false,
  noteLimitReached = false,
  onSaveNote,
  onDeleteNote,
  comments,
  canComment = false,
  commentLimitReached = false,
  commentAuthor,
  onCommentAuthorChange,
  onAddComment,
  onStepSelect,
  onNavigateStep,
  onTogglePlay,
  onPause,
  onPlay,
  stepJumpToken,
  resetToken,
  newSteps = 0,
  onSeekToNew,
  workspace,
  shortenPaths,
  modelMarkers,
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
  const [focusedBlock, setFocusedBlock] = useState<{
    index: number
    event: SessionEvent
    conflict: boolean
  } | null>(null)
  const wasPlayingRef = useRef(false)

  const rowsRef = useRef(rows)
  const activeIndexRef = useRef(activeIndex)
  const onStepSelectRef = useRef(onStepSelect)
  const onNavigateStepRef = useRef(onNavigateStep)
  const focusedBlockRef = useRef(focusedBlock)
  // После первого перехода из окна окно следует за активным шагом.
  const syncFocusRef = useRef(false)

  const count = Math.max(0, Math.min(visibleCount, rows.length))
  const hasVisibleRows = count > 0

  useLayoutEffect(() => {
    rowsRef.current = rows
    activeIndexRef.current = activeIndex
    onStepSelectRef.current = onStepSelect
    onNavigateStepRef.current = onNavigateStep
  }, [rows, activeIndex, onStepSelect, onNavigateStep])

  useLayoutEffect(() => {
    focusedBlockRef.current = focusedBlock
  }, [focusedBlock])

  // Новая сессия или другой набор блоков начинает следование от нижней границы.
  // Смена активного шага не должна включать автоследование: иначе клик по
  // старому блоку возвращает панель к концу списка. Live-обновления меняют
  // `rows`, но не сбрасывают следование, чтобы не выдёргивать прокрутку.
  useLayoutEffect(() => {
    stickRef.current = true
    outputStickRef.current = true
  }, [resetToken])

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

  const handleExpand = useCallback(
    (event: SessionEvent, conflict: boolean) => {
      if (focusedBlock) return
      const row = rowsRef.current.find((candidate) => candidate.step.event.id === event.id)
      wasPlayingRef.current = playing
      if (playing) onPause()
      syncFocusRef.current = false
      setFocusedBlock({ index: row ? row.index : -1, event, conflict })
    },
    [focusedBlock, playing, onPause],
  )

  const closeFocus = useCallback(() => {
    syncFocusRef.current = false
    setFocusedBlock(null)
    if (wasPlayingRef.current) {
      wasPlayingRef.current = false
      onPlay()
    }
  }, [onPlay])

  const navigateFocus = useCallback((direction: -1 | 1) => {
    const current = focusedBlockRef.current
    if (!current) return
    const position = rowsRef.current.findIndex((row) => row.index === current.index)
    if (position < 0) return
    const target = rowsRef.current[position + direction]
    if (!target) return
    const move = onNavigateStepRef.current
    if (move) {
      if (!move(target.index)) return
    } else {
      onStepSelectRef.current(target.index)
    }
    syncFocusRef.current = true
    setFocusedBlock({
      index: target.index,
      event: target.step.event,
      conflict: target.step.conflict,
    })
  }, [])

  // Воспроизведение из окна может сменить активный шаг (следующий блок по
  // пробелу): тогда окно показывает новый активный блок.
  useLayoutEffect(() => {
    if (!focusedBlock || !syncFocusRef.current) return
    const row = rows.find((candidate) => candidate.index === activeIndex)
    if (!row || row.index === focusedBlock.index) return
    setFocusedBlock({ index: row.index, event: row.step.event, conflict: row.step.conflict })
  }, [activeIndex, rows, focusedBlock])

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
            known ?? estimateRowHeight(rowsRef.current[rowIndex]?.step.event)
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
    if (count < WINDOW_THRESHOLD) return null
    return windowRange({
      count,
      scrollTop,
      viewport: viewportHeight,
      estimate: (index) => estimateRowHeight(rows[index]?.step.event),
      overscan: WINDOW_OVERSCAN,
      measured: measuredHeights,
    })
  }, [hasVisibleRows, count, scrollTop, viewportHeight, measuredHeights, rows])

  useLayoutEffect(() => {
    outputStickRef.current = true
  }, [activeIndex])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (scroll && stickRef.current) scrollToBottom(scroll)
    const output = outputRef.current
    if (output && outputStickRef.current) scrollToBottom(output)
  }, [rows, activeIndex, time, measuredHeights, viewportHeight])

  const rowOffset = useCallback((position: number) => {
    const scroll = scrollRef.current
    const padding = scroll
      ? Number.parseFloat(getComputedStyle(scroll).paddingTop) || 0
      : 0
    let offset = padding
    for (let row = 0; row < position; row += 1) {
      const step = rowsRef.current[row]?.step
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
    const realIndex = activeIndexRef.current
    if (realIndex < 0) return
    // Показ выбранного блока важнее автоследования: иначе следующий кадр
    // вернёт панель к концу сессии. После прокрутки следование восстановится,
    // только если блок действительно оказался у нижней границы.
    stickRef.current = false
    outputStickRef.current = false
    const syncStick = () => {
      stickRef.current = isNearBottom(scroll)
      const output = outputRef.current
      if (output) outputStickRef.current = isNearBottom(output)
    }
    const row = scroll.querySelector<HTMLElement>(`[data-step-index="${realIndex}"]`)
    if (row) {
      row.scrollIntoView({ block: 'nearest' })
      setScrollTop(scroll.scrollTop)
      syncStick()
      return
    }
    const position = rowsRef.current.findIndex((candidate) => candidate.index === realIndex)
    if (position < 0) return
    const step = rowsRef.current[position]?.step
    const height = step
      ? (heightsRef.current.get(step.event.id) ?? estimateRowHeight(step.event))
      : 0
    const top = rowOffset(position)
    const current = scroll.scrollTop
    const viewport = scroll.clientHeight
    let target: number | null = null
    if (top < current) target = top
    else if (top + height > current + viewport) target = top + height - viewport
    if (target === null) {
      syncStick()
      return
    }
    scroll.scrollTop = target
    setScrollTop(target)
    syncStick()
  }, [stepJumpToken, rowOffset])

  const focusRowPosition = focusedBlock
    ? rows.findIndex((candidate) => candidate.index === focusedBlock.index)
    : -1
  const focusPosition =
    focusRowPosition >= 0
      ? { current: focusRowPosition + 1, total: rows.length }
      : null

  const focusModal = focusedBlock ? (
    <BlockFocusModal
      event={focusedBlock.event}
      conflict={focusedBlock.conflict}
      notes={notes}
      noteReadOnly={noteReadOnly}
      noteLimitReached={noteLimitReached}
      onSaveNote={onSaveNote}
      onDeleteNote={onDeleteNote}
      comments={comments}
      canComment={canComment}
      commentLimitReached={commentLimitReached}
      commentAuthor={commentAuthor}
      onCommentAuthorChange={onCommentAuthorChange}
      onAddComment={onAddComment}
      onClose={closeFocus}
      workspace={workspace}
      shortenPaths={shortenPaths}
      position={focusPosition}
      canPrev={focusRowPosition > 0}
      canNext={focusRowPosition >= 0 && focusRowPosition < rows.length - 1}
      onPrev={() => navigateFocus(-1)}
      onNext={() => navigateFocus(1)}
      onTogglePlay={onTogglePlay}
    />
  ) : null

  if (count <= 0) {
    return (
      <div className="chat-panel">
        <div className="panel-title">
          <span>Диалог</span>
          {newSteps > 0 && onSeekToNew ? (
            <button
              type="button"
              className="chat-new-steps"
              onClick={onSeekToNew}
              data-testid="chat-new-steps"
            >
              +{newSteps} шагов
            </button>
          ) : null}
        </div>
        <p className="empty-hint">{emptyHint}</p>
        {focusModal}
      </div>
    )
  }

  const renderRow = (position: number) => {
    const row = rows[position]
    if (!row) return null
    const step = row.step
    const isActive = row.index === activeIndex
    const rawFraction = isActive ? revealFraction(step, time) : 1
    const fraction =
      isActive && !playing && (rawFraction === 0 || isConsoleStep(step))
        ? 1
        : rawFraction
    return (
      <ChatRow
        key={step.event.id}
        index={row.index}
        measureIndex={position}
        event={step.event}
        conflict={step.conflict}
        isActive={isActive}
        fraction={fraction}
        highlightQuery={highlightQuery}
        highlightPhrase={highlightPhrase}
        markers={modelMarkers?.get(row.index)}
        notes={notes}
        noteReadOnly={noteReadOnly}
        noteLimitReached={noteLimitReached}
        onSaveNote={onSaveNote}
        onDeleteNote={onDeleteNote}
        comments={comments}
        canComment={canComment}
        commentLimitReached={commentLimitReached}
        commentAuthor={commentAuthor}
        onCommentAuthorChange={onCommentAuthorChange}
        onAddComment={onAddComment}
        onSelect={handleStepSelect}
        onExpand={handleExpand}
        onMeasure={range ? handleMeasure : undefined}
        outputRef={isActive ? outputRef : undefined}
        onOutputScroll={isActive ? handleOutputScroll : undefined}
        workspace={workspace}
        shortenPaths={shortenPaths}
      />
    )
  }

  const topSpacer =
    range && range.start > 0 ? range.offsetTop + range.start * CHAT_GAP : 0
  const bottomSpacer =
    range && range.end < count
      ? range.offsetBottom + (count - range.end) * CHAT_GAP
      : 0

  return (
    <div className="chat-panel">
      <div className="panel-title">
        <span>Диалог</span>
        {newSteps > 0 && onSeekToNew ? (
          <button
            type="button"
            className="chat-new-steps"
            onClick={onSeekToNew}
            data-testid="chat-new-steps"
          >
            +{newSteps} шагов
          </button>
        ) : null}
      </div>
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
          Array.from({ length: count }, (_, position) => renderRow(position))
        )}
      </div>
      {focusModal}
    </div>
  )
}
