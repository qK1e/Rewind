import { memo, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { SessionEvent } from '../core/model'
import { BlockContent } from './BlockContent'

export interface ChatRowProps {
  index: number
  /** Позиция строки в видимом списке для измерений виртуализации. */
  measureIndex?: number
  event: SessionEvent
  conflict: boolean
  isActive: boolean
  fraction: number
  highlightQuery?: string
  highlightPhrase?: boolean
  onSelect: (index: number) => void
  onExpand?: (event: SessionEvent, conflict: boolean) => void
  onMeasure?: (id: string, index: number, height: number, element: HTMLElement) => void
  outputRef?: RefObject<HTMLPreElement | null>
  onOutputScroll?: () => void
}

export const ChatRow = memo(function ChatRow({
  index,
  measureIndex,
  event,
  conflict,
  isActive,
  fraction,
  highlightQuery,
  highlightPhrase = false,
  onSelect,
  onExpand,
  onMeasure,
  outputRef,
  onOutputScroll,
}: ChatRowProps) {
  const rowRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!onMeasure) return
    const row = rowRef.current
    if (!row) return
    const report = () => {
      onMeasure(
        event.id,
        measureIndex ?? index,
        row.getBoundingClientRect().height,
        row,
      )
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(report)
    observer.observe(row)
    return () => observer.disconnect()
  }, [event.id, index, measureIndex, onMeasure])

  const agent = event.agent?.path ?? null
  const clickableClass = isActive ? '' : ' is-clickable'
  const activeClass = isActive ? ' is-active' : ''
  const subagentClass = agent ? ' is-subagent' : ''
  const baseClass = `${activeClass}${clickableClass}${subagentClass}`
  const selectStep = isActive ? undefined : () => onSelect(index)
  const selectTitle = isActive ? undefined : 'Перейти к шагу'
  const expand = onExpand ? () => onExpand(event, conflict) : undefined

  if (event.kind === 'user_message') {
    return (
      <div
        ref={rowRef}
        className={`bubble user${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          onExpand={expand}
        />
      </div>
    )
  }

  if (event.kind === 'assistant_message') {
    return (
      <div
        ref={rowRef}
        className={`bubble assistant${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          onExpand={expand}
        />
      </div>
    )
  }

  if (event.kind === 'reasoning') {
    return (
      <div
        ref={rowRef}
        className={`reasoning${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <BlockContent
          event={event}
          conflict={conflict}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
          onExpand={expand}
        />
      </div>
    )
  }

  return (
    <div
      ref={rowRef}
      className={`tool-card${baseClass}`}
      onClick={selectStep}
      title={selectTitle}
      data-step-index={index}
    >
      <BlockContent
        event={event}
        conflict={conflict}
        fraction={fraction}
        onExpand={expand}
        outputRef={isActive ? outputRef : undefined}
        onOutputScroll={isActive ? onOutputScroll : undefined}
      />
    </div>
  )
})
