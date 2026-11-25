import { useLayoutEffect, useRef } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import { isConsoleStep, revealFraction } from '../core/engine/replay'
import { revealText } from '../core/engine/typing'
import { isNearBottom, scrollToBottom } from '../lib/scroll'
import { describeTool } from '../lib/toolInfo'

export interface ChatRow {
  /** Индекс шага в исходном `Replay`. */
  index: number
  step: ReplayStep
}

interface ChatPanelProps {
  rows: ChatRow[]
  activeIndex: number
  visibleCount: number
  time: number
  playing: boolean
  emptyHint?: string
  onStepSelect: (index: number) => void
}

export function ChatPanel({
  rows,
  activeIndex,
  visibleCount,
  time,
  playing,
  emptyHint = 'Нажмите Play, чтобы начать.',
  onStepSelect,
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const outputRef = useRef<HTMLPreElement>(null)
  const outputStickRef = useRef(true)

  useLayoutEffect(() => {
    stickRef.current = true
    outputStickRef.current = true
  }, [rows])

  useLayoutEffect(() => {
    outputStickRef.current = true
  }, [activeIndex])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (scroll && stickRef.current) scrollToBottom(scroll)
    const output = outputRef.current
    if (output && outputStickRef.current) scrollToBottom(output)
  }, [rows, activeIndex, time])

  const handleScroll = () => {
    const scroll = scrollRef.current
    if (scroll) stickRef.current = isNearBottom(scroll)
  }

  const handleOutputScroll = () => {
    const output = outputRef.current
    if (output) outputStickRef.current = isNearBottom(output)
  }

  const handleStepClick = (index: number) => {
    if (index === activeIndex) return
    stickRef.current = false
    outputStickRef.current = false
    onStepSelect(index)
  }

  if (visibleCount <= 0) {
    return (
      <div className="chat-panel">
        <div className="panel-title">Диалог</div>
        <p className="empty-hint">{emptyHint}</p>
      </div>
    )
  }

  return (
    <div className="chat-panel">
      <div className="panel-title">Диалог</div>
      <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll} data-testid="chat-scroll">
        {rows.map(({ index, step }, position) => {
          if (position >= visibleCount) return null
          const event = step.event
          const isActive = index === activeIndex
          const rawFraction = isActive ? revealFraction(step, time) : 1
          const fraction =
            isActive && !playing && (rawFraction === 0 || isConsoleStep(step))
              ? 1
              : rawFraction
          const selectStep = isActive ? undefined : () => handleStepClick(index)
          const clickableClass = isActive ? '' : ' is-clickable'
          const selectTitle = isActive ? undefined : 'Перейти к шагу'

          const agent = event.agent?.path ?? null

          if (event.kind === 'user_message') {
            return (
              <div
                key={event.id}
                className={`bubble user${isActive ? ' is-active' : ''}${clickableClass}${
                  agent ? ' is-subagent' : ''
                }`}
                onClick={selectStep}
                title={selectTitle}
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
                key={event.id}
                className={`bubble assistant${isActive ? ' is-active' : ''}${clickableClass}${
                  agent ? ' is-subagent' : ''
                }`}
                onClick={selectStep}
                title={selectTitle}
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
                key={event.id}
                className={`reasoning${isActive ? ' is-active' : ''}${clickableClass}${
                  agent ? ' is-subagent' : ''
                }`}
                onClick={selectStep}
                title={selectTitle}
              >
                <span className="reasoning-label">размышление</span>
                {agent ? <span className="agent-badge">{agent}</span> : null}
                <p>{revealText(event.text, fraction)}</p>
              </div>
            )
          }

          if (event.kind !== 'tool') return null

          const info = describeTool(event.tool, event.patchChanges)
          const output = event.output ? revealText(event.output, fraction) : ''

          return (
            <div
              key={event.id}
              className={`tool-card${isActive ? ' is-active' : ''}${clickableClass}${
                agent ? ' is-subagent' : ''
              }`}
              onClick={selectStep}
              title={selectTitle}
            >
              <div className="tool-head">
                <span className="tool-label">{info.label}</span>
                {agent ? <span className="agent-badge">{agent}</span> : null}
                <span className="tool-target" title={info.target}>
                  {info.target}
                </span>
                <span className={`status ${event.status}${step.conflict ? ' conflict' : ''}`}>
                  {step.conflict ? 'конфликт' : event.status}
                </span>
              </div>
              {info.detail ? <div className="tool-detail">{info.detail}</div> : null}
              {output ? (
                <pre
                  className="tool-output"
                  ref={isActive ? outputRef : undefined}
                  onScroll={isActive ? handleOutputScroll : undefined}
                >
                  {output}
                </pre>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
