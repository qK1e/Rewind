import type { SessionMeta } from '../core/model'
import { formatRelative } from '../lib/format'

interface SessionPickerProps {
  sessions: SessionMeta[]
  isTauri: boolean
  loading: boolean
  onDemo: () => void
  onOpenFile: () => void
  onSelectSession: (id: string) => void
}

export function SessionPicker({
  sessions,
  isTauri,
  loading,
  onDemo,
  onOpenFile,
  onSelectSession,
}: SessionPickerProps) {
  return (
    <div className="session-picker">
      <button
        type="button"
        className="ghost-button"
        onClick={onDemo}
        disabled={loading}
        data-testid="load-demo"
      >
        Демо
      </button>

      {isTauri ? (
        <>
          <select
            className="session-select"
            defaultValue=""
            onChange={(event) => {
              if (event.target.value) onSelectSession(event.target.value)
              event.target.value = ''
            }}
            disabled={loading || sessions.length === 0}
            title="Сессии opencode"
          >
            <option value="" disabled>
              {sessions.length === 0 ? 'Сессий opencode нет' : 'Выбрать сессию opencode…'}
            </option>
            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.title} — {formatRelative(session.updatedAt)}
              </option>
            ))}
          </select>
          <button type="button" className="ghost-button" onClick={onOpenFile} disabled={loading}>
            Открыть файл…
          </button>
        </>
      ) : (
        <span className="runtime-hint">
          Браузерный режим: доступен только демо-пример. Локальные сессии — в Tauri.
        </span>
      )}
    </div>
  )
}
