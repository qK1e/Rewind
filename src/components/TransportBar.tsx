import { formatTime } from '../lib/format'

interface TransportBarProps {
  time: number
  totalMs: number
  playing: boolean
  speed: number
  disabled: boolean
  onToggle: () => void
  onRestart: () => void
  onSeek: (value: number) => void
  onSpeed: (value: number) => void
}

const SPEEDS = [0.5, 1, 2, 4]

export function TransportBar({
  time,
  totalMs,
  playing,
  speed,
  disabled,
  onToggle,
  onRestart,
  onSeek,
  onSpeed,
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
      <input
        className="scrubber"
        type="range"
        data-testid="scrubber"
        min={0}
        max={Math.max(1, totalMs)}
        step={10}
        value={Math.min(time, totalMs)}
        onChange={(event) => onSeek(Number(event.target.value))}
        disabled={disabled}
        aria-label="Таймлайн"
      />
      <span className="timecode dim">{formatTime(totalMs)}</span>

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
