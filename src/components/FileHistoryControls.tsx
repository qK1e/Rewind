export type FileViewMode = 'after' | 'diff' | 'before'

export interface ChangePosition {
  current: number
  total: number
}

interface FileHistoryControlsProps {
  changeAvailable: boolean
  contentAvailable?: boolean
  mode: FileViewMode
  onModeChange: (mode: FileViewMode) => void
  filePosition: ChangePosition | null
  sessionPosition: ChangePosition | null
  canPrevFile: boolean
  canNextFile: boolean
  canPrevSession: boolean
  canNextSession: boolean
  onPrevFile: () => void
  onNextFile: () => void
  onPrevSession: () => void
  onNextSession: () => void
}

const MODES: { value: FileViewMode; label: string }[] = [
  { value: 'after', label: 'После' },
  { value: 'diff', label: 'Diff' },
  { value: 'before', label: 'До' },
]

function positionLabel(position: ChangePosition | null): string {
  return position ? `${position.current}/${position.total}` : '–/–'
}

export function FileHistoryControls({
  changeAvailable,
  contentAvailable = true,
  mode,
  onModeChange,
  filePosition,
  sessionPosition,
  canPrevFile,
  canNextFile,
  canPrevSession,
  canNextSession,
  onPrevFile,
  onNextFile,
  onPrevSession,
  onNextSession,
}: FileHistoryControlsProps) {
  return (
    <div className="file-history">
      {changeAvailable ? (
        <div className="view-modes" role="group" aria-label="Режим просмотра файла">
          {MODES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`mode-button${item.value === mode ? ' is-active' : ''}`}
              onClick={() => onModeChange(item.value)}
              aria-pressed={item.value === mode}
              disabled={!contentAvailable && item.value !== 'diff'}
              title={!contentAvailable && item.value !== 'diff' ? 'Содержимое недоступно: есть только diff' : undefined}
              data-testid={`view-${item.value}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="change-nav" role="group" aria-label="Навигация по изменениям файла">
        <span className="change-nav-label">файл</span>
        <button
          type="button"
          className="nav-button"
          onClick={onPrevFile}
          disabled={!canPrevFile}
          title="Предыдущее изменение файла"
          data-testid="file-change-prev"
        >
          ‹
        </button>
        <span className="change-counter" data-testid="file-change-position">
          {positionLabel(filePosition)}
        </span>
        <button
          type="button"
          className="nav-button"
          onClick={onNextFile}
          disabled={!canNextFile}
          title="Следующее изменение файла"
          data-testid="file-change-next"
        >
          ›
        </button>
      </div>

      <div className="change-nav" role="group" aria-label="Навигация по изменениям сессии">
        <span className="change-nav-label">сессия</span>
        <button
          type="button"
          className="nav-button"
          onClick={onPrevSession}
          disabled={!canPrevSession}
          title="Предыдущее изменение сессии"
          data-testid="session-change-prev"
        >
          ‹
        </button>
        <span className="change-counter" data-testid="session-change-position">
          {positionLabel(sessionPosition)}
        </span>
        <button
          type="button"
          className="nav-button"
          onClick={onNextSession}
          disabled={!canNextSession}
          title="Следующее изменение сессии"
          data-testid="session-change-next"
        >
          ›
        </button>
      </div>
    </div>
  )
}
