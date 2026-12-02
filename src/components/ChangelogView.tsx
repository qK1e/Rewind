import type { ReactNode } from 'react'
import { hasContent, type ChangelogEntry } from '../lib/changelog'

interface ChangelogViewProps {
  entries: ChangelogEntry[]
  emptyText?: string
}

const INLINE_PATTERN = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let lastIndex = 0
  let index = 0

  for (const match of text.matchAll(INLINE_PATTERN)) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index))
    const key = `${keyPrefix}-${index}`
    if (match[1]) {
      nodes.push(<code key={key}>{match[1]}</code>)
    } else if (match[2]) {
      nodes.push(<strong key={key}>{match[2]}</strong>)
    } else if (match[3] && match[4]) {
      nodes.push(
        <a key={key} href={match[4]} target="_blank" rel="noreferrer">
          {match[3]}
        </a>,
      )
    }
    lastIndex = match.index + match[0].length
    index += 1
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

export function ChangelogView({ entries, emptyText = 'Изменений пока нет.' }: ChangelogViewProps) {
  const visible = entries.filter((entry) => entry.version !== 'Unreleased' && hasContent(entry))

  if (visible.length === 0) {
    return <p className="changelog-empty">{emptyText}</p>
  }

  return (
    <div className="changelog">
      {visible.map((entry) => (
        <section className="changelog-entry" key={entry.version || 'notes'}>
          {entry.version || entry.date ? (
            <header className="changelog-entry-header">
              {entry.version ? <span className="changelog-version">v{entry.version}</span> : null}
              {entry.date ? <time dateTime={entry.date}>{entry.date}</time> : null}
            </header>
          ) : null}
          {entry.loose.map((line, index) => (
            <p className="changelog-loose" key={`loose-${index}`}>
              {inline(line, `loose-${index}`)}
            </p>
          ))}
          {entry.categories
            .filter((category) => category.items.length > 0)
            .map((category) => (
              <div className="changelog-category" key={category.title}>
                <h4>{category.title}</h4>
                <ul>
                  {category.items.map((item, index) => (
                    <li key={`${category.title}-${index}`}>
                      {inline(item, `${category.title}-${index}`)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </section>
      ))}
    </div>
  )
}
