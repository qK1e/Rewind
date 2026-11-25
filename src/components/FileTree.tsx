interface FileTreeProps {
  files: Map<string, string>
  patchOnlyPaths?: ReadonlySet<string>
  selectedPath: string | null
  activePath: string | null
  onSelect: (path: string) => void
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
}: FileTreeProps) {
  const paths = [...new Set([...files.keys(), ...(patchOnlyPaths ?? [])])].sort()

  return (
    <div className="file-tree">
      <div className="panel-title">
        Файлы <span className="count">{paths.length}</span>
      </div>
      {paths.length === 0 ? (
        <p className="empty-hint">Пока нет изменённых файлов.</p>
      ) : (
        <ul>
          {paths.map((path) => {
            const { dir, name } = splitPath(path)
            const classes = ['file-item']
            if (path === selectedPath) classes.push('is-selected')
            if (path === activePath) classes.push('is-active')
            const patchOnly = patchOnlyPaths?.has(path) ?? false
            return (
              <li key={path}>
                <button
                  type="button"
                  className={classes.join(' ')}
                  onClick={() => onSelect(path)}
                  title={patchOnly ? `${path} (доступен только diff)` : path}
                  data-testid="file-item"
                  data-path={path}
                >
                  <span className="file-name">{name}</span>
                  {patchOnly ? <span className="file-dir">патч</span> : null}
                  {dir ? <span className="file-dir">{dir}</span> : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
