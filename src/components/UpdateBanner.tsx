import type { AppUpdateState } from '../hooks/useAppUpdate'

interface UpdateBannerProps {
  update: AppUpdateState
}

/**
 * Ненавязчивое уведомление о доступном обновлении. Установка начинается только
 * по явному нажатию, а закрытие не мешает работе на текущей версии.
 */
export function UpdateBanner({ update }: UpdateBannerProps) {
  const { status, version, progress, error, install, dismiss, retry } = update

  if (status === 'idle' || status === 'dismissed') return null

  const actionable = status === 'available' || status === 'error'

  return (
    <div
      className="update-banner"
      role="status"
      aria-live="polite"
      data-testid="update-banner"
    >
      <div className="update-banner-body">
        <span className="update-banner-title">
          Доступно обновление{version ? ` v${version}` : ''}
        </span>
        {status === 'downloading' ? (
          <span className="update-banner-status">Загрузка… {progress ?? 0}%</span>
        ) : null}
        {status === 'installing' ? (
          <span className="update-banner-status">Устанавливаем обновление…</span>
        ) : null}
        {status === 'error' ? (
          <span className="update-banner-error">
            {error ?? 'Не удалось установить обновление.'}
          </span>
        ) : null}
      </div>
      <div className="update-banner-actions">
        {actionable ? (
          <button
            type="button"
            className="primary-button"
            onClick={status === 'error' ? retry : install}
          >
            {status === 'error' ? 'Повторить' : 'Обновить'}
          </button>
        ) : null}
        {actionable ? (
          <button
            type="button"
            className="ghost-button"
            onClick={dismiss}
            aria-label="Скрыть уведомление"
            title="Скрыть уведомление"
          >
            ×
          </button>
        ) : null}
      </div>
      {status === 'downloading' ? (
        <div className="update-banner-progress" aria-hidden="true">
          <div style={{ width: `${progress ?? 0}%` }} />
        </div>
      ) : null}
    </div>
  )
}
