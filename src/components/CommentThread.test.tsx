// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Comment } from '../core/model'
import { CommentThread } from './CommentThread'

const actEnvironment = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const COMMENT: Comment = {
  id: 'c1',
  target: { kind: 'step', eventId: 'e1' },
  text: 'проверить вывод',
  createdAt: 1,
}

const TARGET = { kind: 'step', eventId: 'e1' } as const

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

function setText(value: string): void {
  const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="comment-input"]')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter?.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('CommentThread', () => {
  it('без права комментирования показывает только текст', () => {
    act(() => {
      root.render(<CommentThread comments={[COMMENT]} target={TARGET} />)
    })

    expect(container.textContent).toContain('проверить вывод')
    expect(container.querySelector('[data-testid="comment-add"]')).toBeNull()
    expect(container.querySelector('[data-testid="comment-input"]')).toBeNull()
  })

  it('отправляет комментарий и очищает редактор', async () => {
    const onAdd = vi.fn(async () => undefined)
    act(() => {
      root.render(<CommentThread comments={[]} target={TARGET} canComment onAdd={onAdd} />)
    })

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="comment-add"]')!.click()
    })
    setText('новый комментарий')
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="comment-save"]')!.click()
    })
    await flush()

    expect(onAdd).toHaveBeenCalledWith(TARGET, 'новый комментарий')
    expect(container.querySelector('[data-testid="comment-input"]')).toBeNull()
  })

  it('при ошибке сохраняет введённый текст и показывает сообщение', async () => {
    const onAdd = vi.fn(async () => {
      throw new Error('Сервер недоступен')
    })
    act(() => {
      root.render(<CommentThread comments={[]} target={TARGET} canComment onAdd={onAdd} />)
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="comment-add"]')!.click()
    })
    setText('важный текст')
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="comment-save"]')!.click()
    })
    await flush()

    expect(container.querySelector('[data-testid="comment-error"]')?.textContent).toContain(
      'Сервер недоступен',
    )
    expect(
      container.querySelector<HTMLTextAreaElement>('[data-testid="comment-input"]')?.value,
    ).toBe('важный текст')
  })

  it('показывает поле имени и сообщает об изменении', () => {
    const onAuthorChange = vi.fn()
    act(() => {
      root.render(
        <CommentThread
          comments={[]}
          target={TARGET}
          canComment
          author=""
          onAuthorChange={onAuthorChange}
          onAdd={vi.fn()}
        />,
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="comment-add"]')!.click()
    })

    const input = container.querySelector<HTMLInputElement>('[data-testid="comment-author-input"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    act(() => {
      setter?.call(input, 'Анна')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onAuthorChange).toHaveBeenCalledWith('Анна')
  })

  it('без обработчика имени не показывает поле и подписывает комментарий', () => {
    act(() => {
      root.render(
        <CommentThread
          comments={[{ ...COMMENT, author: 'Анна' }]}
          target={TARGET}
          canComment
          onAdd={vi.fn()}
        />,
      )
    })
    expect(container.querySelector('[data-testid="comment-author-input"]')).toBeNull()
    expect(container.querySelector('[data-testid="comment-author"]')?.textContent).toContain('Анна')
  })

  it('блокирует добавление при достигнутом лимите', () => {
    act(() => {
      root.render(
        <CommentThread comments={[]} target={TARGET} canComment limitReached onAdd={vi.fn()} />,
      )
    })
    const add = container.querySelector<HTMLButtonElement>('[data-testid="comment-add"]')!
    expect(add.disabled).toBe(true)
    expect(container.querySelector('[data-testid="comment-limit"]')?.textContent).toContain(
      'Достигнут лимит',
    )
  })
})
