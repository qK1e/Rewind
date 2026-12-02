// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CodeEditor } from './CodeEditor'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function renderEditor(content: string, typing: boolean): void {
  act(() => {
    root.render(
      <CodeEditor content={content} path="src/large.ts" typing={typing} changedLines={[]} />,
    )
  })
}

describe('CodeEditor', () => {
  it('appends typed text beyond the previous document length', () => {
    const before = 'export const value = 1\n'.repeat(500)
    const after = `${before}export const added = 2\n`

    renderEditor(before, false)
    expect(() => renderEditor(after, true)).not.toThrow()
    expect(container.querySelector('.cm-content')?.textContent).toContain(
      'export const added = 2',
    )
  })
})
