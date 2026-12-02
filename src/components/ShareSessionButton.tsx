import { useState } from 'react'
import type { Session } from '../core/model'
import { buildSharePayload, payloadByteSize } from '../core/share/payload'
import { ShareDialog } from './ShareDialog'

interface ShareSessionButtonProps {
  session: Session
  stepCount?: number
}

/**
 * Кнопка публикации открытой сессии. Payload собирается по нажатию, чтобы
 * подготовка не влияла на воспроизведение.
 */
export function ShareSessionButton({ session, stepCount }: ShareSessionButtonProps) {
  const [dialog, setDialog] = useState<{ payload: Session; bytes: number } | null>(null)

  const openDialog = () => {
    const payload = buildSharePayload(session)
    setDialog({ payload, bytes: payloadByteSize(payload) })
  }

  return (
    <div className="session-share">
      <button
        type="button"
        className="ghost-button"
        onClick={openDialog}
        data-testid="share-session"
      >
        Поделиться
      </button>
      {dialog ? (
        <ShareDialog
          session={session}
          stepCount={stepCount}
          payload={dialog.payload}
          payloadBytes={dialog.bytes}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  )
}
