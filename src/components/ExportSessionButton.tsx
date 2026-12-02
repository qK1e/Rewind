import { useState } from 'react'
import type { Session } from '../core/model'
import {
  saveSessionExport,
  type SessionExportResult,
} from '../core/export/saveSessionExport'

type ExportStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; path: string }
  | { kind: 'error'; message: string }

interface ExportSessionButtonProps {
  session: Session
  onSave?: (session: Session) => Promise<SessionExportResult>
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function ExportSessionButton({
  session,
  onSave = saveSessionExport,
}: ExportSessionButtonProps) {
  const [status, setStatus] = useState<ExportStatus>({ kind: 'idle' })

  const startExport = async () => {
    if (status.kind === 'saving') return
    setStatus({ kind: 'saving' })
    try {
      const result = await onSave(session)
      setStatus(
        result.status === 'saved'
          ? { kind: 'saved', path: result.path }
          : { kind: 'idle' },
      )
    } catch (cause) {
      setStatus({ kind: 'error', message: errorMessage(cause) })
    }
  }

  const saving = status.kind === 'saving'

  return (
    <div className="session-export">
      <button
        type="button"
        className="ghost-button"
        onClick={() => void startExport()}
        disabled={saving}
        data-testid="export-session"
      >
        {saving ? 'Экспорт…' : 'Экспорт'}
      </button>
      {status.kind === 'saved' ? (
        <span className="session-export-status" title={status.path}>
          сохранено
        </span>
      ) : null}
      {status.kind === 'error' ? (
        <span className="session-export-error" role="alert">
          {status.message}
        </span>
      ) : null}
    </div>
  )
}
