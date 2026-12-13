// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionEvent } from '../core/model'
import { BlockContent } from './BlockContent'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const readEvent: SessionEvent = {
  id: 'tool-read',
  ts: 0,
  kind: 'tool',
  callId: 'call-read',
  tool: { name: 'read_file', path: 'C:/work/app/src/a.ts' },
  status: 'completed',
}

const bashEvent: SessionEvent = {
  id: 'tool-bash',
  ts: 0,
  kind: 'tool',
  callId: 'call-bash',
  tool: { name: 'bash', command: 'npm test', workdir: 'C:/work/app/packages/web' },
  status: 'completed',
}

function render(
  event: SessionEvent,
  props: { workspace?: string; shortenPaths?: boolean } = {},
) {
  act(() => {
    root.render(<BlockContent event={event} conflict={false} fraction={1} {...props} />)
  })
}

describe('BlockContent tool paths', () => {
  it('shortens a path target and keeps the full path in the title', () => {
    render(readEvent, { workspace: 'C:/work/app' })

    const target = container.querySelector('.tool-target')
    expect(target?.textContent).toBe('src/a.ts')
    expect(target?.getAttribute('title')).toBe('C:/work/app/src/a.ts')
  })

  it('shows the full path when shortening is disabled', () => {
    render(readEvent, { workspace: 'C:/work/app', shortenPaths: false })

    const target = container.querySelector('.tool-target')
    expect(target?.textContent).toBe('C:/work/app/src/a.ts')
    expect(target?.getAttribute('title')).toBe('C:/work/app/src/a.ts')
  })

  it('leaves a non-path target untouched and shortens the workdir detail', () => {
    render(bashEvent, { workspace: 'C:/work/app' })

    const target = container.querySelector('.tool-target')
    const detail = container.querySelector('.tool-detail')
    expect(target?.textContent).toBe('npm test')
    expect(target?.getAttribute('title')).toBe('npm test')
    expect(detail?.textContent).toBe('packages/web')
    expect(detail?.getAttribute('title')).toBe('C:/work/app/packages/web')
  })

  it('leaves the path unchanged without a workspace', () => {
    render(readEvent)

    expect(container.querySelector('.tool-target')?.textContent).toBe('C:/work/app/src/a.ts')
  })
})
