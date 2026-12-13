import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { RefObject } from 'react'
import type { SessionEvent, SessionUsage } from '../core/model'
import { revealText } from '../core/engine/typing'
import { highlightSegments } from '../core/search/sessionSearch'
import { copyCodeText } from '../lib/clipboard'
import { buildUnifiedDiff } from '../lib/diff'
import { formatCost, sessionUsageParts } from '../lib/sessionMetrics'
import { describeTool } from '../lib/toolInfo'
import { shortenToolPath } from '../lib/toolPaths'
import { MarkdownBody } from './MarkdownBody'

export interface BlockContentProps {
  event: SessionEvent
  conflict: boolean
  fraction: number
  highlightQuery?: string
  highlightPhrase?: boolean
  noteCount?: number
  commentCount?: number
  onExpand?: () => void
  outputRef?: RefObject<HTMLPreElement | null>
  onOutputScroll?: () => void
  /** Рабочее пространство сессии для сокращения путей. */
  workspace?: string
  /** Сокращать ли пути в заголовке; по умолчанию включено. */
  shortenPaths?: boolean
}

function renderHighlighted(
  text: string,
  query: string | undefined,
  phrase: boolean,
): ReactNode {
  if (!query) return text
  return highlightSegments(text, query, phrase).map((segment, index) =>
    segment.match ? (
      <mark key={index} className="search-match">
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  )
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

function NoteBadge({ count }: { count: number }) {
  const label = count === 1 ? '1 заметка у шага' : `${count} заметок у шага`
  return (
    <span
      className="note-badge"
      role="note"
      tabIndex={0}
      aria-label={label}
      title={label}
      data-testid="step-note-badge"
    >
      <span aria-hidden="true">✦</span> {count}
    </span>
  )
}

function CommentBadge({ count }: { count: number }) {
  const label = count === 1 ? '1 комментарий у шага' : `${count} комментариев у шага`
  return (
    <span
      className="comment-badge"
      role="note"
      tabIndex={0}
      aria-label={label}
      title={label}
      data-testid="step-comment-badge"
    >
      <span aria-hidden="true">💬</span> {count}
    </span>
  )
}

function TurnUsageBadge({ usage }: { usage: SessionUsage }) {
  const cost = formatCost(usage.cost)
  const detail = sessionUsageParts(usage).join(' · ')
  const title = `Расход хода${detail ? `: ${detail}` : ''}${
    cost ? '; стоимость в единицах провайдера' : ''
  }`
  return (
    <span className="turn-usage" title={title} data-testid="turn-usage">
      {cost ? `≈${cost}` : detail}
    </span>
  )
}

/** Кнопка копирования команды/цели tool-вызова для шапки карточки. */
function ToolCopyButton({ target }: { target: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const copy = () => {
    void copyCodeText(target).then((ok) => {
      if (!ok) return
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    })
  }

  const label = copied ? 'Скопировано' : 'Скопировать команду'

  return (
    <button
      type="button"
      className={`tool-copy${copied ? ' is-copied' : ''}`}
      onClick={(clickEvent) => {
        clickEvent.stopPropagation()
        copy()
      }}
      aria-label={label}
      title={label}
      data-testid="tool-copy"
    >
      <span aria-hidden="true">{copied ? '✓' : '⧉'}</span>
    </button>
  )
}

export function BlockContent({
  event,
  conflict,
  fraction,
  highlightQuery,
  highlightPhrase = false,
  noteCount = 0,
  commentCount = 0,
  onExpand,
  outputRef,
  onOutputScroll,
  workspace,
  shortenPaths = true,
}: BlockContentProps) {
  const toolInfo = useMemo(
    () => (event.kind === 'tool' ? describeTool(event.tool, event.patchChanges) : null),
    [event],
  )
  const agent = event.agent?.path ?? null
  const expand = onExpand ? <ExpandButton onExpand={onExpand} /> : null
  const turnUsage = event.usage ? <TurnUsageBadge usage={event.usage} /> : null

  if (event.kind === 'user_message') {
    return (
      <>
        <div className="block-head">
          <span className="bubble-label">{agent ? 'Задача' : 'Вы'}</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {noteCount > 0 ? <NoteBadge count={noteCount} /> : null}
          {commentCount > 0 ? <CommentBadge count={commentCount} /> : null}
          {expand}
        </div>
        <p>{renderHighlighted(revealText(event.text, fraction), highlightQuery, highlightPhrase)}</p>
      </>
    )
  }

  if (event.kind === 'assistant_message') {
    return (
      <>
        <div className="block-head">
          <span className="bubble-label">Агент</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {turnUsage}
          {noteCount > 0 ? <NoteBadge count={noteCount} /> : null}
          {commentCount > 0 ? <CommentBadge count={commentCount} /> : null}
          {expand}
        </div>
        <MarkdownBody
          text={event.text}
          fraction={fraction}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
        />
      </>
    )
  }

  if (event.kind === 'reasoning') {
    return (
      <>
        <div className="block-head">
          <span className="reasoning-label">размышление</span>
          {agent ? <span className="agent-badge">{agent}</span> : null}
          {turnUsage}
          {noteCount > 0 ? <NoteBadge count={noteCount} /> : null}
          {commentCount > 0 ? <CommentBadge count={commentCount} /> : null}
          {expand}
        </div>
        <p>{renderHighlighted(revealText(event.text, fraction), highlightQuery, highlightPhrase)}</p>
      </>
    )
  }

  if (event.kind !== 'tool') return null

  const info = toolInfo!
  const fullTarget = info.target
  const target =
    shortenPaths && info.targetPath ? shortenToolPath(fullTarget, workspace) : fullTarget
  const fullDetail = info.detail
  const detail =
    shortenPaths && info.detailPath && fullDetail
      ? shortenToolPath(fullDetail, workspace)
      : fullDetail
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
        <span className={`status ${event.status}${conflict ? ' conflict' : ''}`}>
          {conflict ? 'конфликт' : event.status}
        </span>
        {turnUsage}
        {noteCount > 0 ? <NoteBadge count={noteCount} /> : null}
        {commentCount > 0 ? <CommentBadge count={commentCount} /> : null}
        <span className="tool-actions">
          {info.target ? <ToolCopyButton target={info.target} /> : null}
          {expand}
        </span>
      </div>
      {fullTarget ? (
        <code className="tool-target" title={fullTarget} data-testid="tool-target">
          {target}
        </code>
      ) : null}
      {detail ? <div className="tool-detail" title={fullDetail}>{detail}</div> : null}
      {cellDiff ? (
        <pre className="tool-output tool-cell-diff">
          {renderHighlighted(cellDiff, highlightQuery, highlightPhrase)}
        </pre>
      ) : null}
      {output ? (
        <pre
          className="tool-output"
          ref={outputRef}
          onScroll={onOutputScroll}
        >
          {renderHighlighted(output, highlightQuery, highlightPhrase)}
        </pre>
      ) : null}
    </>
  )
}
