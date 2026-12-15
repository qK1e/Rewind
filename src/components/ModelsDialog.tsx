import type { SessionModelSegment } from '../lib/modelSegments'
import { sessionMetricsLabel } from '../lib/sessionMetrics'
import { useDialogFocus } from '../hooks/useDialogFocus'

export interface ModelsDialogProps {
  segments: readonly SessionModelSegment[]
  onNavigate: (stepIndex: number) => void
  onClose: () => void
}

function modelName(segment: SessionModelSegment): string {
  return segment.model.provider
    ? `${segment.model.id} (${segment.model.provider})`
    : segment.model.id
}

function segmentMetrics(segment: SessionModelSegment): string {
  return sessionMetricsLabel({
    usage: segment.usage,
    durationMs: segment.durationMs,
    stepCount: segment.stepCount,
    toolCount: segment.toolCount,
  })
}

/**
 * Обзор моделей сессии в порядке переключения: метрики каждой модели, которой
 * выполнялась работа. Клик по сегменту переводит плеер к его первому шагу.
 */
export function ModelsDialog({ segments, onNavigate, onClose }: ModelsDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)

  return (
    <div
      className="dialog-overlay models-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="models-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog models-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="models-dialog-title"
        data-testid="models-dialog"
      >
        <div className="dialog-header models-header">
          <h2 className="dialog-title" id="models-dialog-title">
            Модели сессии
            <span className="count">{segments.length}</span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть обзор моделей"
            data-testid="models-close"
          >
            Закрыть
          </button>
        </div>

        <p className="models-hint">
          Модели в порядке работы: сколько шагов и вызовов инструментов пришлось на
          каждую и какой расход источник сообщил.
        </p>

        {segments.length === 0 ? (
          <p className="empty-hint" data-testid="models-empty">
            Источник не сообщил модель сессии.
          </p>
        ) : (
          <ul className="models-list">
            {segments.map((segment, index) => {
              const metrics = segmentMetrics(segment)
              const canNavigate = segment.firstStepIndex >= 0
              return (
                <li key={`${index}:${segment.model.id}:${segment.model.provider ?? ''}`}>
                  <button
                    type="button"
                    className="models-entry"
                    onClick={() => {
                      if (canNavigate) onNavigate(segment.firstStepIndex)
                    }}
                    disabled={!canNavigate}
                    data-testid="models-entry"
                  >
                    <span className="models-entry-head">
                      <span className="models-entry-index">{index + 1}</span>
                      <span className="models-entry-title">{modelName(segment)}</span>
                      {canNavigate ? (
                        <span className="models-entry-step">шаг {segment.firstStepIndex + 1}</span>
                      ) : null}
                    </span>
                    {metrics ? (
                      <span className="models-entry-metrics" data-testid="models-entry-metrics">
                        {metrics}
                      </span>
                    ) : (
                      <span className="models-entry-metrics is-empty">
                        Расход и длительность источник не сообщил
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
