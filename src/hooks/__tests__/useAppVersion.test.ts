// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getVersion: vi.fn(),
  isTauriRuntime: vi.fn(),
}))

vi.mock('@tauri-apps/api/app', () => ({ getVersion: mocks.getVersion }))
vi.mock('../../core/sessionLoader', () => ({ isTauriRuntime: mocks.isTauriRuntime }))

import { useAppVersion } from '../useAppVersion'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let version: string

function Probe() {
  const current = useAppVersion()
  useEffect(() => {
    version = current
  })
  return createElement('span', null, current)
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  version = ''
  mocks.getVersion.mockReset()
  mocks.isTauriRuntime.mockReset().mockReturnValue(false)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('useAppVersion', () => {
  it('uses the build version in the browser without calling Tauri', async () => {
    act(() => root.render(createElement(Probe)))
    await flush()

    expect(version).toBe('1.0.0')
    expect(mocks.getVersion).not.toHaveBeenCalled()
  })

  it('prefers the version reported by the Tauri application', async () => {
    mocks.isTauriRuntime.mockReturnValue(true)
    mocks.getVersion.mockResolvedValue('1.2.3')

    act(() => root.render(createElement(Probe)))
    await flush()

    expect(mocks.getVersion).toHaveBeenCalledTimes(1)
    expect(version).toBe('1.2.3')
  })

  it('keeps the build version when Tauri cannot report it', async () => {
    mocks.isTauriRuntime.mockReturnValue(true)
    mocks.getVersion.mockRejectedValue(new Error('unavailable'))

    act(() => root.render(createElement(Probe)))
    await flush()

    expect(version).toBe('1.0.0')
  })
})
