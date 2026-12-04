import { useDialogFocus } from '../hooks/useDialogFocus'
import type { ChangelogEntry } from '../lib/changelog'
import { ChangelogView } from './ChangelogView'

interface WhatsNewDialogProps {
  entries: ChangelogEntry[]
  onClose: () => void
}

export function WhatsNewDialog({ entries, onClose }: WhatsNewDialogProps) {
  const { dialogRef, closeRef } = useDialogFocus(onClose)

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="whats-new-overlay"
    >
      <div
        ref={dialogRef}
        className="dialog whats-new-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        tabIndex={-1}
        data-testid="whats-new-dialog"
      >
        <div className="dialog-header">
          <h2 id="whats-new-title" className="dialog-title">
            Что нового
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close"
            onClick={onClose}
            aria-label="Закрыть"
            data-testid="whats-new-close"
          >
            Закрыть
          </button>
        </div>
        <div className="dialog-content">
          <ChangelogView entries={entries} />
        </div>
      </div>
    </div>
  )
}
