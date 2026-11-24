import { useEffect, useRef } from 'react'
import type { ReplayStep } from '../core/engine/replay'
import { stepFraction } from '../core/engine/replay'
import { revealText } from '../core/engine/typing'
import { describeTool } from '../lib/toolInfo'

interface ChatPanelProps {
  steps: ReplayStep[]
  activeIndex: number
  time: number
}

export function ChatPanel({ steps, activeIndex, time }: ChatPanelProps) {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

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
      <div className="chat-scroll">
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
              {output ? <pre className="tool-output">{output}</pre> : null}
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
    </div>
  )
}
