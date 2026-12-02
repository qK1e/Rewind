import { useState } from 'react'
import type { AppUpdateState } from '../hooks/useAppUpdate'
import { parseChangelog } from '../lib/changelog'
import { ChangelogView } from './ChangelogView'

interface UpdateBannerProps {
  update: AppUpdateState
}

/**
 * Ненавязчивое уведомление о доступном обновлении. Установка начинается только
 * по явному нажатию, а закрытие не мешает работе на текущей версии. Заметки
 * к новой версии показываются по запросу и не запускают загрузку.
 */
export function UpdateBanner({ update }: UpdateBannerProps) {
  const { status, version, notes, progress, error, install, dismiss, retry } = update
  const [showNotes, setShowNotes] = useState(false)

  if (status === 'idle' || status === 'dismissed') return null

  const actionable = status === 'available' || status === 'error'
  const hasNotes = Boolean(notes) && actionable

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
        {hasNotes ? (
          <button
            type="button"
            className="ghost-button"
            onClick={() => setShowNotes((current) => !current)}
            aria-expanded={showNotes}
          >
            {showNotes ? 'Скрыть изменения' : 'Что нового'}
          </button>
        ) : null}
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
      {hasNotes && showNotes ? (
        <div className="update-banner-notes" data-testid="update-notes">
          <ChangelogView entries={parseChangelog(notes ?? '')} />
        </div>
      ) : null}
      {status === 'downloading' ? (
        <div className="update-banner-progress" aria-hidden="true">
          <div style={{ width: `${progress ?? 0}%` }} />
        </div>
      ) : null}
    </div>
  )
}
