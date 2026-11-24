import { useLayoutEffect, useRef } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import { stepFraction } from '../core/engine/replay'
import { revealText } from '../core/engine/typing'
import { isNearBottom, scrollToBottom } from '../lib/scroll'
import { describeTool } from '../lib/toolInfo'

interface ChatPanelProps {
  steps: ReplayStep[]
  activeIndex: number
  time: number
}

export function ChatPanel({ steps, activeIndex, time }: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const outputRef = useRef<HTMLPreElement>(null)
  const outputStickRef = useRef(true)

  useLayoutEffect(() => {
    stickRef.current = true
    outputStickRef.current = true
  }, [steps])

  useLayoutEffect(() => {
    outputStickRef.current = true
  }, [activeIndex])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (scroll && stickRef.current) scrollToBottom(scroll)
    const output = outputRef.current
    if (output && outputStickRef.current) scrollToBottom(output)
  }, [steps, activeIndex, time])

  const handleScroll = () => {
    const scroll = scrollRef.current
    if (scroll) stickRef.current = isNearBottom(scroll)
  }

  const handleOutputScroll = () => {
    const output = outputRef.current
    if (output) outputStickRef.current = isNearBottom(output)
  }

  if (activeIndex < 0) {
    return (
      <div className="chat-panel">
        <div className="panel-title">Диалог</div>
        <p className="empty-hint">Нажмите Play, чтобы начать.</p>
      </div>
    )
  }

  return (
    <div className="chat-panel">
      <div className="panel-title">Диалог</div>
      <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll} data-testid="chat-scroll">
        {steps.map((step, index) => {
          if (index > activeIndex) return null
          const fraction = index === activeIndex ? stepFraction(step, time) : 1
          const event = step.event

          if (event.kind === 'user_message') {
            return (
              <div key={event.id} className="bubble user">
                <span className="bubble-label">Вы</span>
                <p>{revealText(event.text, fraction)}</p>
              </div>
            )
          }

          if (event.kind === 'assistant_message') {
            return (
              <div key={event.id} className="bubble assistant">
                <span className="bubble-label">Агент</span>
                <p>{revealText(event.text, fraction)}</p>
              </div>
            )
          }

          if (event.kind === 'reasoning') {
            return (
              <div key={event.id} className="reasoning">
                <span className="reasoning-label">размышление</span>
                <p>{revealText(event.text, fraction)}</p>
              </div>
            )
          }

          if (event.kind !== 'tool') return null

          const info = describeTool(event.tool)
          const output = event.output ? revealText(event.output, fraction) : ''
          const isActive = index === activeIndex

          return (
            <div key={event.id} className={`tool-card${isActive ? ' is-active' : ''}`}>
              <div className="tool-head">
                <span className="tool-label">{info.label}</span>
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
