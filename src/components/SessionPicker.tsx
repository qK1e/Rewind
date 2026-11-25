import type { SessionMeta } from '../core/model'
import { sessionOptionKey } from '../core/sessionLoader'
import { formatRelative } from '../lib/format'

interface SessionPickerProps {
  sessions: SessionMeta[]
  isTauri: boolean
  loading: boolean
  onDemo: () => void
  onOpenFile: () => void
  onSelectSession: (key: string) => void
}

const GROUPS = [
  { source: 'opencode', label: 'opencode' },
  { source: 'codex', label: 'Codex' },
  { source: 'claude', label: 'Claude Code' },
] as const

export function SessionPicker({
  sessions,
  isTauri,
  loading,
  onDemo,
  onOpenFile,
  onSelectSession,
}: SessionPickerProps) {
  const groups = GROUPS.map((group) => ({
    ...group,
    sessions: sessions.filter((session) => session.source === group.source),
  })).filter((group) => group.sessions.length > 0)

  const placeholder =
    groups.length === 0 ? 'Локальных сессий нет' : 'Выбрать локальную сессию…'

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
            title="Сессии opencode и Codex"
          >
            <option value="" disabled>
              {placeholder}
            </option>
            {groups.map((group) => (
              <optgroup key={group.source} label={group.label}>
                {group.sessions.map((session) => (
                  <option key={sessionOptionKey(session)} value={sessionOptionKey(session)}>
                    {session.title} — {formatRelative(session.updatedAt)}
                  </option>
                ))}
              </optgroup>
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
