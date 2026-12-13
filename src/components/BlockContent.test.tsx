// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionEvent, ToolEvent } from '../core/model'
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
  vi.restoreAllMocks()
})

function bashEvent(command: string, extra: Partial<ToolEvent> = {}): ToolEvent {
  return {
    id: 'event-bash',
    ts: 0,
    kind: 'tool',
    callId: 'call-1',
    tool: { name: 'bash', command },
    status: 'completed',
    ...extra,
  }
}

function render(event: SessionEvent, props: Partial<Parameters<typeof BlockContent>[0]> = {}) {
  act(() => {
    root.render(
      <BlockContent event={event} conflict={false} fraction={1} {...props} />,
    )
  })
}

const readEvent: SessionEvent = {
  id: 'tool-read',
  ts: 0,
  kind: 'tool',
  callId: 'call-read',
  tool: { name: 'read_file', path: 'C:/work/app/src/a.ts' },
  status: 'completed',
}

const bashWorkdirEvent: SessionEvent = {
  id: 'tool-bash',
  ts: 0,
  kind: 'tool',
  callId: 'call-bash',
  tool: { name: 'bash', command: 'npm test', workdir: 'C:/work/app/packages/web' },
  status: 'completed',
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
    render(bashWorkdirEvent, { workspace: 'C:/work/app' })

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

describe('BlockContent: показ команды tool-вызова', () => {
  it('показывает длинную команду целиком, а не только в title', () => {
    const command =
      'git log --oneline -n 50 -- src/components/BlockContent.tsx src/App.css src/lib/toolInfo.ts'
    render(bashEvent(command))

    const target = container.querySelector('[data-testid="tool-target"]')
    expect(target).not.toBeNull()
    expect(target?.textContent).toBe(command)
    // Полный текст не должен зависеть от всплывающей подсказки.
    expect(target?.getAttribute('title')).toBe(command)
  })

  it('сохраняет переводы строк многострочной команды', () => {
    const command = 'set -e\necho "first"\necho "second"'
    render(bashEvent(command))

    const target = container.querySelector('[data-testid="tool-target"]')
    expect(target?.textContent).toBe(command)
    expect(target?.textContent).toContain('\n')
  })

  it('оставляет короткую цель и не добавляет пустую строку для вызова без цели', () => {
    render({
      id: 'event-read',
      ts: 0,
      kind: 'tool',
      callId: 'call-2',
      tool: { name: 'read_file', path: 'src/main.tsx' },
      status: 'completed',
    })
    expect(container.querySelector('[data-testid="tool-target"]')?.textContent).toBe('src/main.tsx')

    render({
      id: 'event-agents',
      ts: 0,
      kind: 'tool',
      callId: 'call-3',
      tool: { name: 'other', rawTool: 'list_agents', raw: {} },
      status: 'completed',
    })
    expect(container.querySelector('[data-testid="tool-target"]')).toBeNull()
  })

  it('сохраняет метку, статус, агента, заметки и действие разворота', () => {
    const onExpand = vi.fn()
    render(
      bashEvent('ls -la', {
        agent: { threadId: 'thread-1', path: 'subagent:reviewer' },
      }),
      { noteCount: 2, onExpand },
    )

    expect(container.querySelector('.tool-label')?.textContent).toBe('bash')
    expect(container.querySelector('.status')?.textContent).toBe('completed')
    expect(container.querySelector('.agent-badge')?.textContent).toBe('subagent:reviewer')
    expect(container.querySelector('[data-testid="step-note-badge"]')?.textContent).toContain('2')
    expect(container.querySelector('[data-testid="block-expand"]')).not.toBeNull()

    // Копирование и разворот — в шапке карточки, а команда вынесена под неё.
    const head = container.querySelector('.tool-head')
    expect(head?.querySelector('[data-testid="tool-copy"]')).not.toBeNull()
    expect(head?.querySelector('[data-testid="block-expand"]')).not.toBeNull()
    expect(head?.querySelector('[data-testid="tool-target"]')).toBeNull()
    expect(container.querySelector('[data-testid="tool-target"]')).not.toBeNull()
  })

  it('копирует команду одним нажатием и не всплывает кликом', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const command = 'npm run test -- --run src/components/BlockContent.test.tsx'
    const onExpand = vi.fn()
    render(bashEvent(command), { onExpand })

    const copyButton = container.querySelector<HTMLButtonElement>('[data-testid="tool-copy"]')
    expect(copyButton).not.toBeNull()
    // Кнопка иконочная: внутри только значок, доступное имя — в aria-label/title.
    expect(copyButton?.getAttribute('aria-label')).toBe('Скопировать команду')
    expect(copyButton?.textContent).toBe('⧉')

    await act(async () => {
      copyButton!.click()
    })

    expect(writeText).toHaveBeenCalledWith(command)
    expect(copyButton?.getAttribute('aria-label')).toBe('Скопировано')
    expect(copyButton?.textContent).toBe('✓')
    expect(onExpand).not.toHaveBeenCalled()
  })
})
