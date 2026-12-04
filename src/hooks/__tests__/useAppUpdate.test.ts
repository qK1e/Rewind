// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  isTauriRuntime: vi.fn(),
}))

vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }))
vi.mock('../../core/sessionLoader', () => ({ isTauriRuntime: mocks.isTauriRuntime }))

import { useAppUpdate, type AppUpdateState } from '../useAppUpdate'

type DownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' }

interface FakeUpdate {
  version: string
  body?: string
  close: ReturnType<typeof vi.fn>
  downloadAndInstall: ReturnType<typeof vi.fn>
}

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let state: AppUpdateState

function Probe() {
  const current = useAppUpdate()
  useEffect(() => {
    state = current
  })
  return null
}

function mount(): void {
  act(() => {
    root.render(createElement(Probe))
  })
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function fakeUpdate(
  version = '0.2.0',
  events: DownloadEvent[] = [],
  failure?: Error,
  body?: string,
): FakeUpdate {
  return {
    version,
    body,
    close: vi.fn().mockResolvedValue(undefined),
    downloadAndInstall: failure
      ? vi.fn().mockRejectedValue(failure)
      : vi.fn(async (callback?: (event: DownloadEvent) => void) => {
          for (const event of events) callback?.(event)
        }),
  }
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mocks.check.mockReset()
  mocks.relaunch.mockReset().mockResolvedValue(undefined)
  mocks.isTauriRuntime.mockReset().mockReturnValue(true)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('useAppUpdate', () => {
  it('does not check for updates outside Tauri', async () => {
    mocks.isTauriRuntime.mockReturnValue(false)

    mount()
    await flush()

    expect(mocks.check).not.toHaveBeenCalled()
    expect(state.status).toBe('idle')
  })

  it('exposes an available update after a successful check', async () => {
    mocks.check.mockResolvedValue(fakeUpdate('0.2.0'))

    mount()
    await flush()

    expect(state.status).toBe('available')
    expect(state.version).toBe('0.2.0')
    expect(state.notes).toBeNull()
    expect(state.error).toBeNull()
  })

  it('exposes non-empty release notes from the update manifest', async () => {
    mocks.check.mockResolvedValue(
      fakeUpdate('0.3.0', [], undefined, '## [0.3.0] - 2026-12-10\n\n### Added\n\n- Новая функция.'),
    )

    mount()
    await flush()

    expect(state.notes).toContain('Новая функция.')
  })

  it('shows nothing when the installed version is up to date', async () => {
    mocks.check.mockResolvedValue(null)

    mount()
    await flush()

    expect(mocks.check).toHaveBeenCalledTimes(1)
    expect(state.status).toBe('idle')
    expect(state.error).toBeNull()
  })

  it('stays idle when the update check fails', async () => {
    mocks.check.mockRejectedValue(new Error('offline'))

    mount()
    await flush()

    expect(state.status).toBe('idle')
    expect(state.error).toBeNull()
  })

  it('installs only on demand and reports download progress', async () => {
    const update = fakeUpdate('0.2.0', [
      { event: 'Started', data: { contentLength: 100 } },
      { event: 'Progress', data: { chunkLength: 40 } },
      { event: 'Progress', data: { chunkLength: 40 } },
      { event: 'Finished' },
    ])
    mocks.check.mockResolvedValue(update)

    mount()
    await flush()
    expect(update.downloadAndInstall).not.toHaveBeenCalled()

    act(() => state.install())
    await flush()

    expect(update.downloadAndInstall).toHaveBeenCalledTimes(1)
    expect(state.progress).toBe(80)
    expect(state.status).toBe('installing')
    expect(mocks.relaunch).toHaveBeenCalledTimes(1)
  })

  it('shows an installation error and allows retrying', async () => {
    const update = fakeUpdate('0.2.0', [], new Error('download failed'))
    update.downloadAndInstall
      .mockRejectedValueOnce(new Error('download failed'))
      .mockResolvedValueOnce(undefined)
    mocks.check.mockResolvedValue(update)

    mount()
    await flush()
    act(() => state.install())
    await flush()

    expect(state.status).toBe('error')
    expect(state.error).toBe('download failed')

    act(() => state.retry())
    await flush()

    expect(update.downloadAndInstall).toHaveBeenCalledTimes(2)
    expect(state.status).toBe('installing')
  })

  it('dismisses the notification and closes the update resource', async () => {
    const update = fakeUpdate('0.2.0')
    mocks.check.mockResolvedValue(update)

    mount()
    await flush()
    act(() => state.dismiss())
    await flush()

    expect(state.status).toBe('dismissed')
    expect(update.close).toHaveBeenCalledTimes(1)
  })
})
