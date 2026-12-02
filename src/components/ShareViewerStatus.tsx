import type { SharedSessionState } from '../hooks/useSharedSession'

interface ShareViewerStatusProps {
  state: SharedSessionState
  onRetry: () => void
}

/**
 * Отдельные состояния страницы просмотра: загрузка, истёкшая и неизвестная
 * ссылка, повреждённый payload и сетевая ошибка с повтором.
 */
export function ShareViewerStatus({ state, onRetry }: ShareViewerStatusProps) {
  switch (state.kind) {
    case 'not_found':
      return (
        <div className="viewer-status" data-testid="share-viewer-not-found">
          <h2>Ссылка не найдена</h2>
          <p>Возможно, в адресе опечатка или публикация была отозвана отправителем.</p>
          <a className="ghost-button" href="/">
            Открыть Rewind
          </a>
        </div>
      )
    case 'expired':
      return (
        <div className="viewer-status" data-testid="share-viewer-expired">
          <h2>Срок действия ссылки истёк</h2>
          <p>Попросите отправителя опубликовать сессию снова.</p>
          <a className="ghost-button" href="/">
            Открыть Rewind
          </a>
        </div>
      )
    case 'invalid':
      return (
        <div className="viewer-status" data-testid="share-viewer-invalid">
          <h2>Публикация недоступна</h2>
          <p>Сервер вернул данные неизвестного формата.</p>
          <a className="ghost-button" href="/">
            Открыть Rewind
          </a>
        </div>
      )
    case 'network':
      return (
        <div className="viewer-status" data-testid="share-viewer-network">
          <h2>Не удалось загрузить сессию</h2>
          <p>{state.message}</p>
          <div className="viewer-status-actions">
            <button type="button" className="primary-button" onClick={onRetry} data-testid="share-viewer-retry">
              Повторить
            </button>
            <a className="ghost-button" href="/">
              Открыть Rewind
            </a>
          </div>
        </div>
      )
    default:
      return (
        <div className="viewer-status" data-testid="share-viewer-loading">
          <div className="session-spinner" aria-hidden="true" />
          <p>Загружаем сессию…</p>
        </div>
      )
  }
}
