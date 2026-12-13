import type { PointerEvent } from 'react'
import type { TimingMode } from '../core/engine/timing'
import type { LiveStatus } from '../core/live/liveController'
import { formatTime } from '../lib/format'

export interface StepPosition {
  current: number
  total: number
}

export interface NoteMarker {
  /** Время на текущей шкале воспроизведения. */
  time: number
  count: number
  stepIndex: number
}

interface TransportBarProps {
  time: number
  frontierTime: number
  totalMs: number
  playing: boolean
  /** Воспроизведение остановлено на конце таймлайна. */
  ended: boolean
  speed: number
  disabled: boolean
  stepPosition: StepPosition | null
  canPrevStep: boolean
  canNextStep: boolean
  focusAvailable: boolean
  focusActive: boolean
  onToggleFocus: () => void
  searchAvailable: boolean
  onOpenSearch: () => void
  stepMode: boolean
  stepAvailable: boolean
  onToggleStep: () => void
  timingMode: TimingMode
  timingAvailable: boolean
  onTimingMode: (mode: TimingMode) => void
  onToggle: () => void
  onRestart: () => void
  onSeek: (value: number) => void
  onRetroSeek: (value: number) => void
  onSpeed: (value: number) => void
  onPrevStep: () => void
  onNextStep: () => void
  liveAvailable: boolean
  liveActive: boolean
  liveStatus: LiveStatus
  liveMessage?: string | null
  liveVisible?: boolean
  newSteps: number
  onToggleLive: () => void
  onSeekToNew: () => void
  noteMarkers?: readonly NoteMarker[]
  onNoteMarker?: (stepIndex: number) => void
}

const SPEEDS = [0.5, 1, 2, 4, 8, 16]

const LIVE_LABELS: Record<LiveStatus, string> = {
  off: '',
  connecting: 'подключение…',
  live: 'слежение',
  idle: 'нет изменений',
  error: 'ошибка',
}

function stepLabel(position: StepPosition | null): string {
  return position ? `${position.current}/${position.total}` : '–/–'
}

export function TransportBar({
  time,
  frontierTime,
  totalMs,
  playing,
  ended,
  speed,
  disabled,
  stepPosition,
  canPrevStep,
  canNextStep,
  focusAvailable,
  focusActive,
  onToggleFocus,
  searchAvailable,
  onOpenSearch,
  stepMode,
  stepAvailable,
  onToggleStep,
  timingMode,
  timingAvailable,
  onTimingMode,
  onToggle,
  onRestart,
  onSeek,
  onRetroSeek,
  onSpeed,
  onPrevStep,
  onNextStep,
  liveAvailable,
  liveActive,
  liveStatus,
  liveMessage,
  liveVisible = true,
  newSteps,
  onToggleLive,
  onSeekToNew,
  noteMarkers = [],
  onNoteMarker,
}: TransportBarProps) {
  const total = Math.max(1, totalMs)
  const current = Math.min(frontierTime, totalMs)
  const retro = Math.min(time, current)
  const percent = (value: number) => `${Math.max(0, Math.min(100, (value / total) * 100))}%`
  const retroPercent = percent(retro)
  const currentPercent = percent(current)
  const retroSpan = percent(current - retro)

  const handleRailPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    if (event.target instanceof HTMLInputElement) return
    if (
      event.target instanceof Element &&
      event.target.closest('.timeline-note-marker')
    ) {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const value = ratio * totalMs
    if (Math.abs(value - retro) < Math.abs(value - current)) onRetroSeek(value)
    else onSeek(value)
  }

  return (
    <div className={`transport${disabled ? ' is-disabled' : ''}`}>
      <div
        className="transport-group transport-playback"
        role="group"
        aria-label="Воспроизведение"
      >
        <button
          type="button"
          className="icon-button"
          onClick={onRestart}
          disabled={disabled}
          title="Начать заново"
          aria-label="Начать заново"
          data-testid="restart"
        >
          <span aria-hidden="true">↺</span>
        </button>
        <button
          type="button"
          className="play-button"
          onClick={onToggle}
          disabled={disabled}
          title={
            playing
              ? 'Пауза'
              : ended
                ? 'Воспроизведение завершено. Начать заново — кнопка ↺'
                : 'Воспроизвести'
          }
          aria-label={playing ? 'Пауза' : 'Воспроизвести'}
          data-testid="play-toggle"
        >
          <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span>
        </button>

        <span className="timecode retro-time" data-testid="time-current">
          {formatTime(time)}
        </span>
        <div className="timeline">
          <div
            className="timeline-rail"
            onPointerDown={handleRailPointerDown}
            title="Жёлтый — ретроспективный ползунок, синий — текущий"
          >
            <div className="timeline-track" />
            <div className="timeline-fill" style={{ width: currentPercent }} />
            <div
              className="timeline-retro-span"
              style={{ left: retroPercent, width: retroSpan }}
            />
            {noteMarkers.map((marker) => {
              const label = `Шаг ${marker.stepIndex + 1}: ${marker.count} заметок`
              return (
                <button
                  key={`${marker.stepIndex}:${marker.time}`}
                  type="button"
                  className="timeline-note-marker"
                  style={{ left: percent(marker.time) }}
                  title={label}
                  aria-label={label}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    onNoteMarker?.(marker.stepIndex)
                  }}
                  data-testid="timeline-note-marker"
                >
                  <span aria-hidden="true">✦{marker.count}</span>
                </button>
              )
            })}
            <input
              className="timeline-range retro-range"
              type="range"
              data-testid="retro-scrubber"
              min={0}
              max={total}
              step={1}
              value={retro}
              onChange={(event) => onRetroSeek(Number(event.target.value))}
              disabled={disabled}
              aria-label="Ретроспективный таймлайн"
            />
            <input
              className="timeline-range current-range"
              type="range"
              data-testid="scrubber"
              min={0}
              max={total}
              step={1}
              value={current}
              onChange={(event) => onSeek(Number(event.target.value))}
              disabled={disabled}
              aria-label="Текущий таймлайн"
            />
          </div>
          <div className="timeline-legend" aria-hidden="true">
            <span className="legend retro">
              <i />
              ретро {formatTime(retro)}
            </span>
            <span className="legend current">
              <i />
              текущий {formatTime(current)}
            </span>
          </div>
        </div>
        <span className="timecode dim">{formatTime(totalMs)}</span>
      </div>

      <div className="change-nav transport-group" role="group" aria-label="Навигация по шагам">
        <span className="change-nav-label">шаг</span>
        <button
          type="button"
          className="nav-button"
          onClick={onPrevStep}
          disabled={disabled || !canPrevStep}
          title="Предыдущий шаг (←)"
          aria-label="Предыдущий шаг"
          aria-keyshortcuts="ArrowLeft"
          data-testid="step-prev"
        >
          <span aria-hidden="true">‹</span>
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
          aria-label="Следующий шаг"
          aria-keyshortcuts="ArrowRight"
          data-testid="step-next"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>

      <div
        className="transport-group transport-modes"
        role="group"
        aria-label="Режимы просмотра"
      >
        <button
          type="button"
          className={`focus-toggle${focusActive ? ' is-active' : ''}`}
          onClick={onToggleFocus}
          aria-pressed={focusActive}
          disabled={disabled || !focusAvailable}
          title={focusAvailable ? 'Показывать только правки (F)' : 'В сессии нет правок'}
          data-testid="focus-edits"
        >
          Только правки
        </button>

        <button
          type="button"
          className={`focus-toggle step-toggle${stepMode ? ' is-active' : ''}`}
          onClick={onToggleStep}
          aria-pressed={stepMode}
          disabled={disabled || !stepAvailable}
          title={
            stepAvailable
              ? 'Останавливаться в конце каждого шага'
              : 'В сессии нет шагов'
          }
          data-testid="step-mode"
        >
          Пошагово
        </button>
      </div>

      <div
        className="transport-group transport-search"
        role="group"
        aria-label="Поиск по сессии"
      >
        <button
          type="button"
          className="focus-toggle search-toggle"
          onClick={onOpenSearch}
          disabled={disabled || !searchAvailable}
          title="Поиск по диалогу и файлам (Ctrl+F)"
          aria-keyshortcuts="Control+F"
          data-testid="search-toggle"
        >
          Поиск
        </button>
      </div>

      {liveVisible ? (
        <div className="live-controls transport-group" role="group" aria-label="Живое слежение">
          <button
            type="button"
            className={`live-toggle${liveActive ? ' is-active' : ''}`}
            onClick={onToggleLive}
            aria-pressed={liveActive}
            disabled={!liveAvailable}
            title={
              liveAvailable
                ? liveActive
                  ? 'Выключить слежение за источником'
                  : 'Следить за новыми шагами сессии'
                : 'Источник не поддерживает живое слежение'
            }
            data-testid="live-toggle"
          >
            <span className={`live-dot live-${liveStatus}`} aria-hidden="true" />
            Live
          </button>
          {liveStatus !== 'off' ? (
            <span
              className={`live-status live-${liveStatus}`}
              data-testid="live-status"
              title={liveMessage ?? undefined}
            >
              {LIVE_LABELS[liveStatus]}
            </span>
          ) : null}
          {newSteps > 0 ? (
            <button
              type="button"
              className="live-new-steps"
              onClick={onSeekToNew}
              data-testid="live-new-steps"
              title="Перейти к новым шагам"
            >
              +{newSteps}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="transport-group transport-speed" role="group" aria-label="Темп и скорость">
        <div className="tempo" role="group" aria-label="Темп воспроизведения">
          <span className="tempo-label">темп</span>
          <button
            type="button"
            className={`tempo-toggle${timingMode === 'cinematic' ? ' is-active' : ''}`}
            onClick={() => onTimingMode('cinematic')}
            aria-pressed={timingMode === 'cinematic'}
            disabled={disabled}
            title="Постепенная кинематографичная печать"
            data-testid="tempo-cinematic"
          >
            кино
          </button>
          <button
            type="button"
            className={`tempo-toggle${timingMode === 'real' ? ' is-active' : ''}`}
            onClick={() => onTimingMode('real')}
            aria-pressed={timingMode === 'real'}
            disabled={disabled || !timingAvailable}
            title={
              timingAvailable
                ? 'Темп по реальным timestamp’ам источника'
                : 'В источнике нет пригодных timestamp’ов'
            }
            data-testid="tempo-real"
          >
            реал
          </button>
        </div>

        <div className="speeds" role="group" aria-label="Скорость воспроизведения">
          {SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              className={value === speed ? 'speed is-active' : 'speed'}
              onClick={() => onSpeed(value)}
              disabled={disabled}
              aria-pressed={value === speed}
              aria-label={`Скорость ${value}×`}
              data-testid={`speed-${value}`}
            >
              {value}×
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
