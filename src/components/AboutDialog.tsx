import { useCallback, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import type { ChangelogEntry } from '../lib/changelog'
import { ChangelogView } from './ChangelogView'

export const RELEASES_URL = 'https://github.com/qK1e/Rewind/releases'

interface AboutDialogProps {
  version: string
  entries: ChangelogEntry[]
  onClose: () => void
}

export function AboutDialog({ version, entries, onClose }: AboutDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)
  const [copied, setCopied] = useState(false)

  const copyReleasesUrl = useCallback(() => {
    if (!navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(RELEASES_URL)
      .then(() => setCopied(true))
      .catch(() => setCopied(false))
  }, [])

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="about-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog about-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        tabIndex={-1}
        data-testid="about-dialog"
      >
        <div className="dialog-header">
          <h2 id="about-title" className="dialog-title">
            О программе
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть"
            data-testid="about-close"
          >
            Закрыть
          </button>
        </div>
        <div className="dialog-content about-content">
          <div className="about-summary">
            <div className="about-product">
              Rewind <span className="about-version">v{version}</span>
            </div>
            <p className="about-description">Видеоплеер для сессий ИИ-агентов.</p>
            <p className="about-license">Лицензия MIT</p>
          </div>
          <div className="about-releases">
            <span className="about-releases-label">Релизы</span>
            <code className="about-releases-url">{RELEASES_URL}</code>
            <button type="button" className="ghost-button" onClick={copyReleasesUrl}>
              {copied ? 'Скопировано' : 'Скопировать ссылку'}
            </button>
          </div>
          <h3 className="about-changelog-title">История изменений</h3>
          <ChangelogView entries={entries} />
        </div>
      </div>
    </div>
  )
}
