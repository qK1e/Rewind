// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionExportResult } from '../core/export/saveSessionExport'
import type { Session } from '../core/model'
import { ExportSessionButton } from './ExportSessionButton'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const SESSION: Session = {
  version: 1,
  id: 'session',
  source: 'generic',
  title: 'Demo',
  events: [],
}

let container: HTMLDivElement
let root: Root

function button(): HTMLButtonElement {
  const element = container.querySelector<HTMLButtonElement>('[data-testid="export-session"]')
  if (!element) throw new Error('кнопка экспорта не найдена')
  return element
}

function render(onSave: (session: Session) => Promise<SessionExportResult>): void {
  act(() => {
    root.render(<ExportSessionButton session={SESSION} onSave={onSave} />)
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ExportSessionButton', () => {
  it('показывает прогресс и результат сохранения', async () => {
    let resolve: (result: SessionExportResult) => void = () => {}
    const pending = new Promise<SessionExportResult>((done) => {
      resolve = done
    })
    const onSave = vi.fn(() => pending)
    render(onSave)

    await act(async () => {
      button().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(onSave).toHaveBeenCalledWith(SESSION)
    expect(button().disabled).toBe(true)
    expect(button().textContent).toBe('Экспорт…')

    await act(async () => {
      resolve({ status: 'saved', path: 'C:\\out\\session.json' })
      await pending
    })

    expect(button().disabled).toBe(false)
    expect(button().textContent).toBe('Экспорт')
    expect(container.textContent).toContain('сохранено')
  })

  it('не показывает результат при отмене диалога', async () => {
    render(async () => ({ status: 'cancelled' }))

    await act(async () => {
      button().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(button().disabled).toBe(false)
    expect(container.textContent).not.toContain('сохранено')
  })

  it('показывает ошибку и оставляет кнопку доступной', async () => {
    render(async () => {
      throw new Error('нет доступа к диску')
    })

    await act(async () => {
      button().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(button().disabled).toBe(false)
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'нет доступа к диску',
    )
  })
})
