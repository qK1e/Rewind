import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import type { SessionEvent } from '../core/model'
import { revealText } from '../core/engine/typing'
import { buildUnifiedDiff } from '../lib/diff'
import { describeTool } from '../lib/toolInfo'

export interface ChatRowProps {
  index: number
  /** Позиция строки в видимом списке для измерений виртуализации. */
  measureIndex?: number
  event: SessionEvent
  conflict: boolean
  isActive: boolean
  fraction: number
  onSelect: (index: number) => void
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
  onSelect,
  onMeasure,
  outputRef,
  onOutputScroll,
}: ChatRowProps) {
  const rowRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!onMeasure) return
    const element = rowRef.current
    if (!element) return
    const report = () => {
      onMeasure(
        event.id,
        measureIndex ?? index,
        element.getBoundingClientRect().height,
        element,
      )
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(report)
    observer.observe(element)
    return () => observer.disconnect()
  }, [event.id, index, measureIndex, onMeasure])

  const toolInfo = useMemo(
    () => (event.kind === 'tool' ? describeTool(event.tool, event.patchChanges) : null),
    [event],
  )

  const agent = event.agent?.path ?? null
  const clickableClass = isActive ? '' : ' is-clickable'
  const activeClass = isActive ? ' is-active' : ''
  const subagentClass = agent ? ' is-subagent' : ''
  const baseClass = `${activeClass}${clickableClass}${subagentClass}`
  const selectStep = isActive ? undefined : () => onSelect(index)
  const selectTitle = isActive ? undefined : 'Перейти к шагу'

  if (event.kind === 'user_message') {
    return (
      <div
        ref={rowRef}
        className={`bubble user${baseClass}`}
        onClick={selectStep}
        title={selectTitle}
        data-step-index={index}
      >
        <span className="bubble-label">{agent ? 'Задача' : 'Вы'}</span>
        {agent ? <span className="agent-badge">{agent}</span> : null}
        <p>{revealText(event.text, fraction)}</p>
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
        <span className="bubble-label">Агент</span>
        {agent ? <span className="agent-badge">{agent}</span> : null}
        <p>{revealText(event.text, fraction)}</p>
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
        <span className="reasoning-label">размышление</span>
        {agent ? <span className="agent-badge">{agent}</span> : null}
        <p>{revealText(event.text, fraction)}</p>
      </div>
    )
  }

  if (event.kind !== 'tool') return null

  const info = toolInfo!
  const output = event.output ? revealText(event.output, fraction) : ''
  const cellDiff =
    event.tool.name === 'notebook_edit' &&
    (event.tool.oldSource !== undefined || event.tool.newSource !== undefined)
      ? revealText(
          buildUnifiedDiff(
            `${event.tool.path}#${event.tool.cellId ?? 'cell'}`,
            event.tool.oldSource ?? '',
            event.tool.newSource ?? '',
          ),
          fraction,
        )
      : ''

  return (
    <div
      ref={rowRef}
      className={`tool-card${baseClass}`}
      onClick={selectStep}
      title={selectTitle}
      data-step-index={index}
    >
      <div className="tool-head">
        <span className="tool-label">{info.label}</span>
        {agent ? <span className="agent-badge">{agent}</span> : null}
        <span className="tool-target" title={info.target}>
          {info.target}
        </span>
        <span className={`status ${event.status}${conflict ? ' conflict' : ''}`}>
          {conflict ? 'конфликт' : event.status}
        </span>
      </div>
      {info.detail ? <div className="tool-detail">{info.detail}</div> : null}
      {cellDiff ? <pre className="tool-output tool-cell-diff">{cellDiff}</pre> : null}
      {output ? (
        <pre
          className="tool-output"
          ref={isActive ? outputRef : undefined}
          onScroll={isActive ? onOutputScroll : undefined}
        >
          {output}
        </pre>
      ) : null}
    </div>
  )
})
