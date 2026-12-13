import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '../core/model'
import {
  DEFAULT_SHARE_CONFIG,
  ShareError,
  type PublishResult,
  type ShareServerConfig,
  fetchConfig,
  publish,
  revoke,
} from '../core/share/client'
import {
  ShareConfigError,
  loadShareBaseUrl,
  loadShareUploadToken,
  normalizeShareBaseUrl,
  saveShareBaseUrl,
  saveShareUploadToken,
  shareBaseUrlFromLink,
} from '../core/share/config'
import { buildSharePayload, checkPayloadSize, payloadByteSize } from '../core/share/payload'
import { addShareLink, loadShareLinks, removeShareLink, type ShareLinkRecord } from '../lib/shareHistory'
import { sessionSourceLabel } from '../lib/sessionList'
import { ShareCommentsDialog } from './ShareCommentsDialog'

type Stage = 'configure' | 'uploading' | 'success' | 'error'

type ConfigState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; config: ShareServerConfig }
  | { kind: 'error'; message: string }

export interface ShareDialogClient {
  fetchConfig: typeof fetchConfig
  publish: typeof publish
  revoke: typeof revoke
}

export interface ShareDialogProps {
  session: Session
  stepCount?: number
  payload?: Session
  payloadBytes?: number
  initialBaseUrl?: string
  initialUploadToken?: string
  client?: Partial<ShareDialogClient>
  storage?: { local?: Storage | null; session?: Storage | null }
  now?: () => number
  /** Просмотр опубликованной сессии: диалог публикации недоступен. */
  readOnly?: boolean
  onClose: () => void
  onPublished?: (record: ShareLinkRecord) => void
  onRevoked?: (id: string) => void
}

function errorMessage(cause: unknown): string {
  if (cause instanceof ShareError) return cause.message
  if (cause instanceof ShareConfigError) return cause.message
  return cause instanceof Error ? cause.message : String(cause)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  const units = ['КиБ', 'МиБ', 'ГиБ']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}

function formatExpiry(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ShareDialog({
  session,
  stepCount,
  payload,
  payloadBytes,
  initialBaseUrl,
  initialUploadToken,
  client,
  storage,
  now = Date.now,
  readOnly = false,
  onClose,
  onPublished,
  onRevoked,
}: ShareDialogProps) {
  const configClient = client?.fetchConfig ?? fetchConfig
  const publishClient = client?.publish ?? publish
  const revokeClient = client?.revoke ?? revoke

  const sharePayload = useMemo(() => payload ?? buildSharePayload(session), [payload, session])
  const bytes = useMemo(
    () => payloadBytes ?? payloadByteSize(sharePayload),
    [payloadBytes, sharePayload],
  )

  const [stage, setStage] = useState<Stage>('configure')
  const [baseUrl, setBaseUrl] = useState(() => initialBaseUrl ?? loadShareBaseUrl(storage?.local))
  const [uploadToken, setUploadToken] = useState(
    () => initialUploadToken ?? loadShareUploadToken(storage?.session),
  )
  const [ttlDays, setTtlDays] = useState(DEFAULT_SHARE_CONFIG.defaultTtlDays)
  const [confirmed, setConfirmed] = useState(false)
  const [configState, setConfigState] = useState<ConfigState>({ kind: 'idle' })
  const [checkedBaseUrl, setCheckedBaseUrl] = useState<string | null>(null)
  const [result, setResult] = useState<PublishResult | null>(null)
  const [revoked, setRevoked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [links, setLinks] = useState<ShareLinkRecord[]>(() => loadShareLinks(storage?.local, now()))
  const [commentsTarget, setCommentsTarget] = useState<{
    baseUrl: string
    id: string
    title: string
  } | null>(null)

  const uploadController = useRef<AbortController | null>(null)
  const configController = useRef<AbortController | null>(null)
  const linkInput = useRef<HTMLInputElement | null>(null)

  const normalizedBaseUrl = useMemo(() => {
    try {
      return normalizeShareBaseUrl(baseUrl)
    } catch {
      return null
    }
  }, [baseUrl])

  const checkServer = useCallback(
    async (value: string) => {
      configController.current?.abort()
      let normalized: string
      try {
        normalized = normalizeShareBaseUrl(value)
      } catch (cause) {
        setCheckedBaseUrl(null)
        setConfigState({ kind: 'error', message: errorMessage(cause) })
        return
      }
      if (!normalized) {
        setCheckedBaseUrl(null)
        setConfigState({ kind: 'idle' })
        return
      }

      const controller = new AbortController()
      configController.current = controller
      setCheckedBaseUrl(normalized)
      setConfigState({ kind: 'loading' })
      try {
        const config = await configClient(normalized, { signal: controller.signal })
        if (controller.signal.aborted) return
        setConfigState({ kind: 'ready', config })
        setTtlDays((current) => {
          if (config.ttlDays.includes(current)) return current
          if (config.ttlDays.includes(config.defaultTtlDays)) return config.defaultTtlDays
          return config.ttlDays[0] ?? DEFAULT_SHARE_CONFIG.defaultTtlDays
        })
      } catch (cause) {
        if (controller.signal.aborted) return
        setConfigState({ kind: 'error', message: errorMessage(cause) })
      }
    },
    [configClient],
  )

  const initialBaseUrlRef = useRef(initialBaseUrl ?? loadShareBaseUrl(storage?.local))

  useEffect(() => {
    const timer = setTimeout(() => {
      void checkServer(initialBaseUrlRef.current)
    }, 0)
    return () => {
      clearTimeout(timer)
      configController.current?.abort()
    }
  }, [checkServer])

  useEffect(() => {
    return () => uploadController.current?.abort()
  }, [])

  const config = configState.kind === 'ready' ? configState.config : null
  const maxBytes = config?.maxBytes ?? DEFAULT_SHARE_CONFIG.maxBytes
  const sizeCheck =
    payloadBytes !== undefined
      ? { ok: payloadBytes <= maxBytes, bytes: payloadBytes, limitBytes: maxBytes }
      : checkPayloadSize(sharePayload, maxBytes)
  const ttlOptions = config?.ttlDays ?? DEFAULT_SHARE_CONFIG.ttlDays
  const serverReady =
    configState.kind === 'ready' && normalizedBaseUrl !== null && checkedBaseUrl === normalizedBaseUrl
  const canPublish = Boolean(serverReady && confirmed && sizeCheck.ok && normalizedBaseUrl)

  const handleEsc = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (stage === 'uploading') {
        uploadController.current?.abort()
        setStage('configure')
        return
      }
      onClose()
    },
    [onClose, stage],
  )

  useEffect(() => {
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [handleEsc])

  const handleClose = () => {
    uploadController.current?.abort()
    configController.current?.abort()
    onClose()
  }

  const handleCheckServer = () => {
    void checkServer(baseUrl)
  }

  const handleCopy = async (text: string, input: HTMLInputElement | null, id: string | null) => {
    let copiedOk = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        copiedOk = true
      }
    } catch {
      copiedOk = false
    }

    if (!copiedOk) {
      input?.focus()
      input?.select()
      try {
        copiedOk = document.execCommand?.('copy') ?? false
      } catch {
        copiedOk = false
      }
    }

    if (id === null) setCopied(copiedOk)
    else setCopiedId(copiedOk ? id : null)
    if (!copiedOk) {
      setError('Не удалось скопировать автоматически — выделите ссылку и скопируйте вручную')
    }
  }

  const startPublish = async () => {
    if (!normalizedBaseUrl || !canPublish) return
    const controller = new AbortController()
    uploadController.current = controller
    setStage('uploading')
    setError(null)
    setCopied(false)

    try {
      const savedBaseUrl = saveShareBaseUrl(normalizedBaseUrl, storage?.local)
      saveShareUploadToken(uploadToken, storage?.session)

      const published = await publishClient({
        baseUrl: savedBaseUrl,
        session: sharePayload,
        ttlDays,
        uploadToken: uploadToken.trim() || undefined,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return

      const record: ShareLinkRecord = {
        id: published.id,
        url: published.url,
        expiresAt: published.expiresAt,
        deleteToken: published.deleteToken,
        title: session.title,
        createdAt: now(),
      }
      setLinks(addShareLink(record, storage?.local, now()))
      setResult(published)
      setRevoked(false)
      setStage('success')
      onPublished?.(record)
    } catch (cause) {
      if (controller.signal.aborted) return
      if (cause instanceof ShareError && cause.code === 'aborted') return
      setError(errorMessage(cause))
      setStage('error')
    } finally {
      if (uploadController.current === controller) uploadController.current = null
    }
  }

  const cancelUpload = () => {
    uploadController.current?.abort()
    setStage('configure')
  }

  const revokeRecord = async (record: ShareLinkRecord) => {
    setHistoryError(null)
    try {
      const targetBaseUrl = shareBaseUrlFromLink(record.url)
      await revokeClient({
        baseUrl: targetBaseUrl,
        id: record.id,
        deleteToken: record.deleteToken,
      })
      setLinks(removeShareLink(record.id, storage?.local, now()))
      onRevoked?.(record.id)
      if (result?.id === record.id) {
        setRevoked(true)
        setCopied(false)
      }
    } catch (cause) {
      setHistoryError(errorMessage(cause))
    }
  }

  // Просмотр опубликованной сессии: диалог и кнопка «Опубликовать» недоступны.
  if (readOnly) return null

  return (
    <div className="share-overlay" data-testid="share-overlay">
      <div
        className="session-modal share-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
        data-testid="share-dialog"
      >
        <div className="session-modal-header">
          <h2 id="share-dialog-title">Поделиться сессией</h2>
          <button
            type="button"
            className="ghost-button"
            onClick={handleClose}
            data-testid="share-close"
          >
            Закрыть
          </button>
        </div>

        {stage === 'configure' ? (
          <div className="share-body">
            <dl className="share-summary">
              <div>
                <dt>Сессия</dt>
                <dd>{session.title}</dd>
              </div>
              <div>
                <dt>Источник</dt>
                <dd>{sessionSourceLabel(session)}</dd>
              </div>
              <div>
                <dt>Шагов</dt>
                <dd>{stepCount ?? session.events.length}</dd>
              </div>
              <div>
                <dt>Заметок</dt>
                <dd data-testid="share-notes">{sharePayload.notes?.length ?? 0}</dd>
              </div>
              <div>
                <dt>Размер</dt>
                <dd data-testid="share-size">
                  {formatBytes(bytes)}
                  {config ? ` из ${formatBytes(config.maxBytes)}` : ''}
                </dd>
              </div>
            </dl>

            <p className="share-warning" data-testid="share-warning">
              Любой, у кого есть ссылка, сможет открыть эту сессию целиком: сообщения, код, вывод
              команд и заметки. Секреты в тексте сессии не распознаются автоматически. Ссылку
              можно отозвать, а срок её жизни ограничен.
            </p>

            {!sizeCheck.ok ? (
              <p className="share-error" role="alert">
                Сессия слишком велика для публикации: {formatBytes(bytes)} при лимите{' '}
                {formatBytes(maxBytes)}.
              </p>
            ) : null}

            <label className="share-field">
              <span>Срок жизни ссылки</span>
              <select
                value={ttlDays}
                onChange={(event) => setTtlDays(Number(event.target.value))}
                data-testid="share-ttl"
              >
                {ttlOptions.map((days) => (
                  <option key={days} value={days}>
                    {days} дней
                  </option>
                ))}
              </select>
            </label>

            <label className="share-field">
              <span>Адрес share-сервера</span>
              <span className="share-inline">
                <input
                  type="url"
                  value={baseUrl}
                  placeholder="https://share.example.com"
                  className={configState.kind === 'error' ? 'is-invalid' : undefined}
                  aria-invalid={configState.kind === 'error'}
                  aria-describedby="share-config-status"
                  onChange={(event) => setBaseUrl(event.target.value)}
                  onBlur={() => {
                    if (normalizedBaseUrl !== null && normalizedBaseUrl !== checkedBaseUrl) {
                      void checkServer(baseUrl)
                    }
                  }}
                  data-testid="share-base-url"
                />
                <button
                  type="button"
                  className="ghost-button"
                  onClick={handleCheckServer}
                  disabled={configState.kind === 'loading'}
                  data-testid="share-check-server"
                >
                  {configState.kind === 'loading' ? 'Проверяем…' : 'Проверить'}
                </button>
              </span>
              <span
                id="share-config-status"
                className={`share-config share-config-${configState.kind}`}
                data-testid="share-config-status"
                role={configState.kind === 'error' ? 'alert' : 'status'}
                aria-live="polite"
              >
                {configState.kind === 'loading' ? 'Проверяем сервер…' : null}
                {configState.kind === 'ready' ? 'Сервер доступен' : null}
                {configState.kind === 'idle' ? 'Укажите адрес share-сервера' : null}
                {configState.kind === 'error'
                  ? `Сервер недоступен: ${configState.message}`
                  : null}
              </span>
            </label>

            <label className="share-field">
              <span>Токен доступа (если сервер его требует)</span>
              <input
                type="password"
                value={uploadToken}
                autoComplete="off"
                onChange={(event) => setUploadToken(event.target.value)}
                data-testid="share-upload-token"
              />
            </label>

            <label className="share-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                data-testid="share-confirm"
              />
              <span>Я понимаю, что ссылка публичная и содержит данные сессии</span>
            </label>

            {error ? (
              <p className="share-error" role="alert" data-testid="share-error">
                {error}
              </p>
            ) : null}

            <div className="share-actions">
              <button type="button" className="ghost-button" onClick={handleClose}>
                Отмена
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => void startPublish()}
                disabled={!canPublish}
                data-testid="share-publish"
              >
                Опубликовать
              </button>
            </div>

            {links.length > 0 ? (
              <section className="share-history" data-testid="share-history">
                <h3>Последние ссылки</h3>
                {links.map((link) => (
                  <div className="share-history-row" key={link.id}>
                    <span className="share-history-title">{link.title}</span>
                    <a href={link.url} target="_blank" rel="noreferrer">
                      {link.url}
                    </a>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => void handleCopy(link.url, null, link.id)}
                      data-testid={`share-history-copy-${link.id}`}
                    >
                      {copiedId === link.id ? 'Скопировано' : 'Копировать'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() =>
                        setCommentsTarget({
                          baseUrl: shareBaseUrlFromLink(link.url),
                          id: link.id,
                          title: link.title,
                        })
                      }
                      data-testid={`share-history-comments-${link.id}`}
                    >
                      Комментарии
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => void revokeRecord(link)}
                      data-testid={`share-history-revoke-${link.id}`}
                    >
                      Отозвать
                    </button>
                    <span className="share-history-expiry">
                      до {formatExpiry(link.expiresAt)}
                    </span>
                  </div>
                ))}
                {historyError ? (
                  <p className="share-error" role="alert">
                    {historyError}
                  </p>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}

        {stage === 'uploading' ? (
          <div className="share-body">
            <p className="share-progress" data-testid="share-progress">
              Публикация сессии… Не закрывайте приложение до завершения загрузки.
            </p>
            <div className="share-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={cancelUpload}
                data-testid="share-cancel-upload"
              >
                Отменить загрузку
              </button>
            </div>
          </div>
        ) : null}

        {stage === 'success' && result ? (
          <div className="share-body">
            {revoked ? (
              <p className="share-success" data-testid="share-revoked">
                Ссылка отозвана. Открыть сессию по ней больше нельзя.
              </p>
            ) : (
              <>
                <p className="share-success">Ссылка готова. Скопируйте её и отправьте получателю.</p>
                <div className="share-link-row">
                  <input
                    ref={linkInput}
                    type="text"
                    readOnly
                    value={result.url}
                    data-testid="share-link"
                    onFocus={(event) => event.target.select()}
                  />
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => void handleCopy(result.url, linkInput.current, null)}
                    data-testid="share-copy"
                  >
                    {copied ? 'Скопировано' : 'Копировать'}
                  </button>
                </div>
                <p className="share-expiry" data-testid="share-expiry">
                  Ссылка действует до {formatExpiry(result.expiresAt)}
                </p>
                {error ? (
                  <p className="share-error" role="alert" data-testid="share-error">
                    {error}
                  </p>
                ) : null}
                <div className="share-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() =>
                      setCommentsTarget({
                        baseUrl: shareBaseUrlFromLink(result.url),
                        id: result.id,
                        title: session.title,
                      })
                    }
                    data-testid="share-view-comments"
                  >
                    Комментарии
                  </button>
                  <a className="ghost-button" href={result.url} target="_blank" rel="noreferrer">
                    Открыть
                  </a>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() =>
                      void revokeRecord({
                        id: result.id,
                        url: result.url,
                        expiresAt: result.expiresAt,
                        deleteToken: result.deleteToken,
                        title: session.title,
                        createdAt: now(),
                      })
                    }
                    data-testid="share-revoke"
                  >
                    Отозвать ссылку
                  </button>
                  <button type="button" className="ghost-button" onClick={handleClose}>
                    Готово
                  </button>
                </div>
              </>
            )}
            {historyError ? (
              <p className="share-error" role="alert">
                {historyError}
              </p>
            ) : null}
          </div>
        ) : null}

        {stage === 'error' ? (
          <div className="share-body">
            <p className="share-error" role="alert" data-testid="share-error">
              {error}
            </p>
            <div className="share-actions">
              <button type="button" className="ghost-button" onClick={handleClose}>
                Закрыть
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setError(null)
                  setStage('configure')
                }}
                data-testid="share-retry"
              >
                Повторить
              </button>
            </div>
          </div>
        ) : null}

        {commentsTarget ? (
          <ShareCommentsDialog
            baseUrl={commentsTarget.baseUrl}
            id={commentsTarget.id}
            title={commentsTarget.title}
            onClose={() => setCommentsTarget(null)}
          />
        ) : null}
      </div>
    </div>
  )
}
