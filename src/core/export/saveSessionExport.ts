import { save } from '@tauri-apps/plugin-dialog'
import { writeTextFile } from '@tauri-apps/plugin-fs'
import type { Session } from '../model'
import { sessionExportFileName, serializeSession } from './sessionExport'

export type SessionExportResult =
  | { status: 'saved'; path: string }
  | { status: 'cancelled' }

/** Открывает системный диалог и сохраняет подготовленный `session.v1`. */
export async function saveSessionExport(session: Session): Promise<SessionExportResult> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
    throw new Error('экспорт доступен только в desktop-приложении')
  }

  const path = await save({
    defaultPath: sessionExportFileName(session),
    filters: [{ name: 'Rewind session', extensions: ['json'] }],
  })
  if (!path) return { status: 'cancelled' }

  await writeTextFile(path, serializeSession(session))
  return { status: 'saved', path }
}
