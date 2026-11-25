import { formatTime } from '../lib/format'

export interface StepPosition {
  current: number
  total: number
}

interface TransportBarProps {
  time: number
  frontierTime: number
  totalMs: number
  playing: boolean
  speed: number
  disabled: boolean
  stepPosition: StepPosition | null
  canPrevStep: boolean
  canNextStep: boolean
  onToggle: () => void
  onRestart: () => void
  onSeek: (value: number) => void
  onRetroSeek: (value: number) => void
  onSpeed: (value: number) => void
  onPrevStep: () => void
  onNextStep: () => void
}

const SPEEDS = [0.5, 1, 2, 4, 8, 16]

function stepLabel(position: StepPosition | null): string {
  return position ? `${position.current}/${position.total}` : '–/–'
}

export function TransportBar({
  time,
  frontierTime,
  totalMs,
  playing,
  speed,
  disabled,
  stepPosition,
  canPrevStep,
  canNextStep,
  onToggle,
  onRestart,
  onSeek,
  onRetroSeek,
  onSpeed,
  onPrevStep,
  onNextStep,
}: TransportBarProps) {
  return (
    <div className={`transport${disabled ? ' is-disabled' : ''}`}>
      <button type="button" className="icon-button" onClick={onRestart} disabled={disabled} title="Начать заново">
        ↺
      </button>
      <button
        type="button"
        className="play-button"
        onClick={onToggle}
        disabled={disabled}
        title={playing ? 'Пауза' : 'Воспроизвести'}
        data-testid="play-toggle"
      >
        {playing ? '❚❚' : '▶'}
      </button>

      <span className="timecode" data-testid="time-current">
        {formatTime(time)}
      </span>
      <div className="timeline">
        <div className="timeline-row">
          <span className="timeline-label" title="Текущий ползунок: какие блоки уже появились">
            тек.
          </span>
          <input
            className="scrubber"
            type="range"
            data-testid="scrubber"
            min={0}
            max={Math.max(1, totalMs)}
            step={1}
            value={Math.min(frontierTime, totalMs)}
            onChange={(event) => onSeek(Number(event.target.value))}
            disabled={disabled}
            aria-label="Текущий таймлайн"
            title={`Текущий: ${formatTime(frontierTime)}`}
          />
        </div>
        <div className="timeline-row">
          <span className="timeline-label" title="Ретроспективный ползунок: активный блок">
            ретро
          </span>
          <input
            className="scrubber retro-scrubber"
            type="range"
            data-testid="retro-scrubber"
            min={0}
            max={Math.max(1, frontierTime)}
            step={1}
            value={Math.min(time, frontierTime)}
            onChange={(event) => onRetroSeek(Number(event.target.value))}
            disabled={disabled}
            aria-label="Ретроспективный таймлайн"
            title={`Ретроспектива: ${formatTime(time)}`}
          />
        </div>
      </div>
      <span className="timecode dim">{formatTime(totalMs)}</span>

      <div className="change-nav" role="group" aria-label="Навигация по шагам">
        <span className="change-nav-label">шаг</span>
        <button
          type="button"
          className="nav-button"
          onClick={onPrevStep}
          disabled={disabled || !canPrevStep}
          title="Предыдущий шаг (←)"
          aria-keyshortcuts="ArrowLeft"
          data-testid="step-prev"
        >
          ‹
        </button>
        <span className="change-counter" data-testid="step-position">
          {stepLabel(stepPosition)}
        </span>
        <button
          type="button"
          className="nav-button"
          onClick={onNextStep}
          disabled={disabled || !canNextStep}
          title="Следующий шаг (→)"
          aria-keyshortcuts="ArrowRight"
          data-testid="step-next"
        >
          ›
        </button>
      </div>

      <div className="speeds">
        {SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            className={value === speed ? 'speed is-active' : 'speed'}
            onClick={() => onSpeed(value)}
            disabled={disabled}
            data-testid={`speed-${value}`}
          >
            {value}×
          </button>
        ))}
      </div>
    </div>
  )
}
