import { useState } from 'react'
import type { Session } from '../core/model'
import { buildSharePayload, payloadByteSize } from '../core/share/payload'
import { ShareDialog } from './ShareDialog'

interface ShareSessionButtonProps {
  session: Session
  stepCount?: number
  /** Просмотр опубликованной сессии: публикация недоступна. */
  readOnly?: boolean
}

/**
 * Кнопка публикации открытой сессии. Payload собирается по нажатию, чтобы
 * подготовка не влияла на воспроизведение. В режиме просмотра по ссылке
 * (`readOnly`) кнопка и диалог публикации не рендерятся.
 */
export function ShareSessionButton({
  session,
  stepCount,
  readOnly = false,
}: ShareSessionButtonProps) {
  const [dialog, setDialog] = useState<{ payload: Session; bytes: number } | null>(null)

  if (readOnly) return null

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
