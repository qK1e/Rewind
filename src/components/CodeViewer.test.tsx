// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CodeViewer } from './CodeViewer'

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

function renderViewer(files: Map<string, string>, path: string | null): void {
  act(() => {
    root.render(
      <CodeViewer
        files={files}
        path={path}
        typing={false}
        conflict={false}
        diff={null}
        changedLines={[]}
        mode="after"
        before={null}
        diffText={null}
      />,
    )
  })
}

describe('CodeViewer', () => {
  it('shows an explicit unavailable state instead of an empty editor', () => {
    renderViewer(new Map(), 'src/ImportWeeklyNewsContactOperation.php')

    expect(container.textContent).toContain('Содержимое недоступно для этого файла.')
    expect(container.textContent).not.toContain('строк')
    expect(container.querySelector('[data-testid="content-unavailable"]')).not.toBeNull()
    expect(container.querySelector('.cm-host')).toBeNull()
  })

  it('shows the empty selection state without a path', () => {
    renderViewer(new Map(), null)

    expect(container.textContent).toContain('Файл не выбран')
    expect(container.textContent).not.toContain('строк')
  })
})
