import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { windowRange } from '../lib/windowRange'

const FILE_WINDOW_THRESHOLD = 200
const FILE_WINDOW_OVERSCAN = 20
const FILE_ROW_HEIGHT = 34

interface FileTreeProps {
  files: Map<string, string>
  patchOnlyPaths?: ReadonlySet<string>
  selectedPath: string | null
  activePath: string | null
  onSelect: (path: string) => void
  noteCounts?: ReadonlyMap<string, number>
  commentCounts?: ReadonlyMap<string, number>
}

function splitPath(path: string): { dir: string; name: string } {
  const index = path.lastIndexOf('/')
  if (index === -1) return { dir: '', name: path }
  return { dir: path.slice(0, index + 1), name: path.slice(index + 1) }
}

export function FileTree({
  files,
  patchOnlyPaths,
  selectedPath,
  activePath,
  onSelect,
  noteCounts,
  commentCounts,
}: FileTreeProps) {
  const scrollRef = useRef<HTMLUListElement>(null)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [rowHeight, setRowHeight] = useState(FILE_ROW_HEIGHT)

  const paths = useMemo(
    () => [...new Set([...files.keys(), ...(patchOnlyPaths ?? [])])].sort(),
    [files, patchOnlyPaths],
  )

  const windowed = paths.length > FILE_WINDOW_THRESHOLD
  const pathsRef = useRef(paths)
  const rowHeightRef = useRef(rowHeight)

  useLayoutEffect(() => {
    pathsRef.current = paths
    rowHeightRef.current = rowHeight
  }, [paths, rowHeight])

  const handleScroll = useCallback(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    setScrollTop(scroll.scrollTop)
  }, [])

  useLayoutEffect(() => {
    if (!windowed) return
    const scroll = scrollRef.current
    if (!scroll) return
    const update = () => setViewportHeight(scroll.clientHeight)
    update()
    const read = () => {
      const value = Number.parseFloat(
        getComputedStyle(scroll).getPropertyValue('--file-row-height'),
      )
      if (Number.isFinite(value) && value > 0) setRowHeight(value)
    }
    read()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [windowed])

  const range = useMemo(() => {
    if (!windowed) return null
    return windowRange({
      count: paths.length,
      scrollTop,
      viewport: viewportHeight,
      estimate: rowHeight,
      overscan: FILE_WINDOW_OVERSCAN,
    })
  }, [windowed, paths.length, scrollTop, viewportHeight, rowHeight])

  useLayoutEffect(() => {
    if (!activePath) return
    const scroll = scrollRef.current
    if (!scroll) return
    const index = pathsRef.current.indexOf(activePath)
    if (index < 0) return
    const row = scroll.querySelector<HTMLElement>(`[data-file-index="${index}"]`)
    if (row) {
      row.scrollIntoView({ block: 'nearest' })
      setScrollTop(scroll.scrollTop)
      return
    }
    const height = rowHeightRef.current
    const padding = Number.parseFloat(getComputedStyle(scroll).paddingTop) || 0
    const top = padding + index * height
    const current = scroll.scrollTop
    const viewport = scroll.clientHeight
    let target: number | null = null
    if (top < current) target = top
    else if (top + height > current + viewport) target = top + height - viewport
    if (target === null) return
    scroll.scrollTop = target
    setScrollTop(target)
  }, [activePath])

  const renderItem = (path: string, index: number) => {
    const { dir, name } = splitPath(path)
    const classes = ['file-item']
    if (path === selectedPath) classes.push('is-selected')
    if (path === activePath) classes.push('is-active')
    const patchOnly = patchOnlyPaths?.has(path) ?? false
    const noteCount = noteCounts?.get(path) ?? 0
    const commentCount = commentCounts?.get(path) ?? 0
    const parts: string[] = [path]
    if (noteCount > 0) parts.push(`заметок: ${noteCount}`)
    if (commentCount > 0) parts.push(`комментариев: ${commentCount}`)
    return (
      <li key={path} data-file-index={index} style={{ height: rowHeight }}>
        <button
          type="button"
          className={classes.join(' ')}
          onClick={() => onSelect(path)}
          title={
            patchOnly
              ? `${path} (доступен только diff)`
              : parts.length > 1
                ? parts.join(' · ')
                : path
          }
          aria-label={
            parts.length > 1 ? `${name}, ${parts.slice(1).join(', ')}` : undefined
          }
          data-testid="file-item"
          data-path={path}
        >
          <span className="file-name">{name}</span>
          {noteCount > 0 ? (
            <span
              className="file-note-badge"
              aria-hidden="true"
              data-testid="file-note-marker"
            >
              <span aria-hidden="true">✦</span> {noteCount}
            </span>
          ) : null}
          {commentCount > 0 ? (
            <span
              className="file-comment-badge"
              aria-hidden="true"
              data-testid="file-comment-marker"
            >
              <span aria-hidden="true">💬</span> {commentCount}
            </span>
          ) : null}
          {patchOnly ? <span className="file-dir">патч</span> : null}
          {dir ? <span className="file-dir">{dir}</span> : null}
        </button>
      </li>
    )
  }

  const topSpacer = range && range.start > 0 ? range.offsetTop : 0
  const bottomSpacer = range && range.end < paths.length ? range.offsetBottom : 0

  return (
    <div className="file-tree" data-testid="file-tree">
      <div className="panel-title">
        Файлы <span className="count">{paths.length}</span>
      </div>
      {paths.length === 0 ? (
        <p className="empty-hint">Пока нет изменённых файлов.</p>
      ) : (
        <ul ref={scrollRef} onScroll={handleScroll}>
          {range ? (
            <>
              {topSpacer > 0 ? (
                <li className="file-spacer" style={{ height: topSpacer }} aria-hidden="true" />
              ) : null}
              {Array.from({ length: range.end - range.start }, (_, offset) =>
                renderItem(paths[range.start + offset], range.start + offset),
              )}
              {bottomSpacer > 0 ? (
                <li className="file-spacer" style={{ height: bottomSpacer }} aria-hidden="true" />
              ) : null}
            </>
          ) : (
            paths.map((path, index) => renderItem(path, index))
          )}
        </ul>
      )}
    </div>
  )
}
