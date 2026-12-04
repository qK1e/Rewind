import { useEffect, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { isTauriRuntime } from '../core/sessionLoader'

const BUILD_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'

/**
 * Версия установленной сборки. В браузере берётся из Vite, в Tauri уточняется
 * у самого приложения, чтобы совпадать с `tauri.conf.json`.
 */
export function useAppVersion(): string {
  const [version, setVersion] = useState(BUILD_VERSION)

  useEffect(() => {
    if (!isTauriRuntime()) return
    let cancelled = false
    void getVersion()
      .then((next) => {
        if (!cancelled && next) setVersion(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  return version
}
