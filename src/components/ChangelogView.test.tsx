// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangelogEntry } from '../lib/changelog'
import { ChangelogView } from './ChangelogView'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

function entry(overrides: Partial<ChangelogEntry> = {}): ChangelogEntry {
  return {
    version: '1.2.0',
    date: '2026-12-10',
    categories: [{ title: 'Added', items: ['Новая **функция** с `code`.'] }],
    loose: [],
    ...overrides,
  }
}

function render(entries: ChangelogEntry[]): void {
  act(() => {
    root.render(<ChangelogView entries={entries} />)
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

describe('ChangelogView', () => {
  it('renders version, date, category and formatted items', () => {
    render([entry()])

    expect(container.textContent).toContain('v1.2.0')
    expect(container.textContent).toContain('2026-12-10')
    expect(container.textContent).toContain('Added')
    expect(container.querySelector('strong')?.textContent).toBe('функция')
    expect(container.querySelector('code')?.textContent).toBe('code')
  })

  it('renders loose text and inline links', () => {
    render([
      entry({
        categories: [],
        loose: ['Подробности в [релизе](https://example.com/releases).'],
      }),
    ])

    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/releases')
    expect(container.textContent).toContain('Подробности в релизе')
  })

  it('skips Unreleased and empty sections', () => {
    render([entry({ version: 'Unreleased', date: null, categories: [] }), entry({ categories: [] })])

    expect(container.textContent).toContain('Изменений пока нет.')
  })

  it('renders markup as text instead of injecting HTML', () => {
    render([entry({ categories: [{ title: 'Fixed', items: ['<script>alert(1)</script>'] }] })])

    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<script>alert(1)</script>')
  })
})
