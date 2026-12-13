// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Comment } from '../core/model'
import { ShareCommentsDialog } from './ShareCommentsDialog'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const COMMENT: Comment = {
  id: 'c1',
  target: { kind: 'change', eventId: 'e1', path: 'src/a.ts' },
  text: 'поправьте это',
  createdAt: 1,
}

let container: HTMLDivElement
let root: Root

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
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

describe('ShareCommentsDialog', () => {
  it('загружает и показывает комментарии с целью и текстом', async () => {
    const client = vi.fn(async () => [COMMENT])
    act(() => {
      root.render(
        <ShareCommentsDialog baseUrl="https://share.example" id="abc" client={client} onClose={vi.fn()} />,
      )
    })
    await flush()

    expect(container.querySelectorAll('[data-testid="share-comments-item"]')).toHaveLength(1)
    expect(container.textContent).toContain('src/a.ts')
    expect(container.textContent).toContain('поправьте это')
  })

  it('показывает пустой ответ отдельным сообщением', async () => {
    const client = vi.fn(async () => [] as Comment[])
    act(() => {
      root.render(
        <ShareCommentsDialog baseUrl="https://share.example" id="abc" client={client} onClose={vi.fn()} />,
      )
    })
    await flush()

    expect(container.querySelector('[data-testid="share-comments-empty"]')).not.toBeNull()
  })

  it('показывает ошибку и повторяет загрузку', async () => {
    const client = vi
      .fn()
      .mockRejectedValueOnce(new Error('Сервер недоступен'))
      .mockResolvedValueOnce([COMMENT])
    act(() => {
      root.render(
        <ShareCommentsDialog baseUrl="https://share.example" id="abc" client={client} onClose={vi.fn()} />,
      )
    })
    await flush()
    expect(container.querySelector('[data-testid="share-comments-error"]')?.textContent).toContain(
      'Сервер недоступен',
    )

    act(() =>
      container.querySelector<HTMLButtonElement>('[data-testid="share-comments-retry"]')!.click(),
    )
    await flush()

    expect(container.querySelector('[data-testid="share-comments-item"]')).not.toBeNull()
  })
})
