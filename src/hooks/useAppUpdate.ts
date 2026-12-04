import { useCallback, useEffect, useRef, useState } from 'react'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { isTauriRuntime } from '../core/sessionLoader'

export type UpdateStatus =
  | 'idle'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'error'
  | 'dismissed'

export interface AppUpdateState {
  status: UpdateStatus
  version: string | null
  notes: string | null
  progress: number | null
  error: string | null
  install: () => void
  dismiss: () => void
  retry: () => void
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Проверяет обновление один раз после запуска и управляет его установкой.
 * Проверка идёт только в Tauri и не блокирует загрузку сессии; ошибка проверки
 * (нет сети, недоступный endpoint) остаётся невидимой для пользователя.
 */
export function useAppUpdate(): AppUpdateState {
  const [status, setStatus] = useState<UpdateStatus>('idle')
  const [version, setVersion] = useState<string | null>(null)
  const [notes, setNotes] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const updateRef = useRef<Update | null>(null)
  const mountedRef = useRef(true)
  const checkStartedRef = useRef(false)
  const installingRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const update = updateRef.current
      updateRef.current = null
      if (update) void update.close().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    if (!isTauriRuntime()) return
    // StrictMode дважды запускает эффекты в разработке: проверяем обновление
    // один раз, а результат применяем, если компонент всё ещё смонтирован.
    if (checkStartedRef.current) return
    checkStartedRef.current = true

    void (async () => {
      try {
        const update = await check()
        if (!mountedRef.current) {
          if (update) void update.close().catch(() => undefined)
          return
        }
        if (!update) return
        updateRef.current = update
        setVersion(update.version)
        setNotes(update.body?.trim() ? update.body : null)
        setStatus('available')
      } catch {
        // Проверка обновлений не должна мешать приложению.
      }
    })()
  }, [])

  const install = useCallback(() => {
    const update = updateRef.current
    if (!update || installingRef.current) return
    installingRef.current = true

    setStatus('downloading')
    setProgress(0)
    setError(null)

    void (async () => {
      let downloaded = 0
      let total: number | null = null
      try {
        await update.downloadAndInstall((event) => {
          if (!mountedRef.current) return
          if (event.event === 'Started') {
            total = event.data.contentLength ?? null
            setProgress(0)
            return
          }
          if (event.event === 'Progress') {
            downloaded += event.data.chunkLength
            if (total && total > 0) {
              setProgress(Math.min(100, Math.round((downloaded / total) * 100)))
            }
            return
          }
          setStatus('installing')
        })
        if (!mountedRef.current) return
        setStatus('installing')
        // На Windows установщик обычно уже завершил процесс. Если он ещё жив,
        // перезапускаем приложение вручную.
        await relaunch()
      } catch (cause) {
        installingRef.current = false
        if (!mountedRef.current) return
        setStatus('error')
        setError(errorMessage(cause))
      }
    })()
  }, [])

  const dismiss = useCallback(() => {
    const update = updateRef.current
    updateRef.current = null
    setStatus('dismissed')
    setProgress(null)
    setError(null)
    setNotes(null)
    if (update) void update.close().catch(() => undefined)
  }, [])

  const retry = useCallback(() => {
    if (updateRef.current) {
      install()
      return
    }
    setStatus('idle')
    setError(null)
  }, [install])

  return { status, version, notes, progress, error, install, dismiss, retry }
}
