import { useMemo } from 'react'
import type { RefObject } from 'react'
import type { SessionEvent } from '../core/model'
import { revealText } from '../core/engine/typing'
import { buildUnifiedDiff } from '../lib/diff'
import { describeTool } from '../lib/toolInfo'
import { MarkdownBody } from './MarkdownBody'

export interface BlockContentProps {
  event: SessionEvent
  conflict: boolean
  fraction: number
  onExpand?: () => void
  outputRef?: RefObject<HTMLPreElement | null>
  onOutputScroll?: () => void
}

function ExpandButton({ onExpand }: { onExpand: () => void }) {
  return (
    <button
      type="button"
      className="block-expand"
      onClick={(clickEvent) => {
        clickEvent.stopPropagation()
        onExpand()
      }}
      aria-label="Развернуть блок"
      title="Развернуть блок"
      data-testid="block-expand"
    >
      ⤢
    </button>
  )
}

export function BlockContent({
  event,
  conflict,
  fraction,
  onExpand,
  outputRef,
  onOutputScroll,
}: BlockContentProps) {
  const toolInfo = useMemo(
    () => (event.kind === 'tool' ? describeTool(event.tool, event.patchChanges) : null),
    [event],
  )
  const agent = event.agent?.path ?? null
  const expand = onExpand ? <ExpandButton onExpand={onExpand} /> : null

  if (event.kind === 'user_message') {
    return (
      <>
        <div className="block-head">
          <span className="bubble-label">{agent ? 'Задача' : 'Вы'}</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {expand}
        </div>
        <p>{revealText(event.text, fraction)}</p>
      </>
    )
  }

  if (event.kind === 'assistant_message') {
    return (
      <>
        <div className="block-head">
          <span className="bubble-label">Агент</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {expand}
        </div>
        <MarkdownBody text={event.text} fraction={fraction} />
      </>
    )
  }

  if (event.kind === 'reasoning') {
    return (
      <>
        <div className="block-head">
          <span className="reasoning-label">размышление</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {expand}
        </div>
        <p>{revealText(event.text, fraction)}</p>
      </>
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
    <>
      <div className="tool-head">
        <span className="tool-label">{info.label}</span>
        {agent ? <span className="agent-badge">{agent}</span> : null}
        <span className="tool-target" title={info.target}>
          {info.target}
        </span>
        <span className={`status ${event.status}${conflict ? ' conflict' : ''}`}>
          {conflict ? 'конфликт' : event.status}
        </span>
        {expand}
      </div>
      {info.detail ? <div className="tool-detail">{info.detail}</div> : null}
      {cellDiff ? <pre className="tool-output tool-cell-diff">{cellDiff}</pre> : null}
      {output ? (
        <pre
          className="tool-output"
          ref={outputRef}
          onScroll={onOutputScroll}
        >
          {output}
        </pre>
      ) : null}
    </>
  )
}
