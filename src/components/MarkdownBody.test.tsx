// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownBody, MarkdownErrorBoundary } from './MarkdownBody'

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

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function render(element: ReactElement) {
  act(() => root.render(element))
}

async function renderMarkdown(text: string, fraction = 1) {
  render(<MarkdownBody text={text} fraction={fraction} />)
  await flush()
}

describe('MarkdownBody', () => {
  it('renders Markdown elements and GFM tables', async () => {
    await renderMarkdown(
      '# Заголовок\n\n- один\n- два\n\n> цитата\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n`inline` и [ссылка](https://example.com)',
    )

    const body = container.querySelector('[data-testid="markdown-body"]')
    expect(body).not.toBeNull()
    expect(body?.querySelector('h1')?.textContent).toBe('Заголовок')
    expect(body?.querySelectorAll('li')).toHaveLength(2)
    expect(body?.querySelector('blockquote')?.textContent).toContain('цитата')
    expect(body?.querySelectorAll('th')).toHaveLength(2)
    expect(body?.querySelectorAll('td')).toHaveLength(2)
    expect(body?.querySelector('.md-inline-code')?.textContent).toBe('inline')
    expect(body?.querySelector('a')?.getAttribute('href')).toBe('https://example.com')
  })

  it('removes scripts, event handlers and dangerous links', async () => {
    await renderMarkdown(
      '<script>alert(1)</script>\n\n[опасная](javascript:alert(1))\n\n![схема](https://evil.test/x.png)',
    )

    const body = container.querySelector('[data-testid="markdown-body"]')
    expect(body?.querySelector('script')).toBeNull()
    expect(body?.innerHTML).not.toContain('onerror')
    expect(body?.innerHTML).not.toContain('javascript:')

    const link = body?.querySelector('a')
    expect(link?.getAttribute('href') ?? '').not.toContain('javascript:')
  })

  it('does not request external images until the user asks', async () => {
    await renderMarkdown('![схема](https://evil.test/x.png)')

    expect(container.querySelector('img')).toBeNull()
    const load = container.querySelector<HTMLButtonElement>('[data-testid="markdown-image-load"]')
    expect(load).not.toBeNull()
    expect(load?.textContent).toContain('схема')

    act(() => load!.click())
    const image = container.querySelector('img')
    expect(image).not.toBeNull()
    expect(image?.getAttribute('src')).toBe('https://evil.test/x.png')
    expect(image?.getAttribute('alt')).toBe('схема')
  })

  it('reveals Markdown gradually with the typed fraction', async () => {
    const text = 'Вступление\n\n## Раздел\n\n- один\n- два'
    await renderMarkdown(text, 0.6)

    const partial = container.querySelector('[data-testid="markdown-body"]')
    expect(partial?.querySelector('h2')?.textContent).toBe('Раздел')
    expect(partial?.textContent).not.toContain('два')
    expect(partial?.textContent?.length ?? 0).toBeLessThan(text.length)

    await renderMarkdown(text, 1)
    const full = container.querySelector('[data-testid="markdown-body"]')
    expect(full?.querySelectorAll('li')).toHaveLength(2)
    expect(full?.textContent).toContain('два')
  })

  it('highlights search matches in Markdown without touching code', async () => {
    render(
      <MarkdownBody
        text={'Поиск **совпадений** в разметке\n\n```ts\nconst совпадений = 1\n```'}
        highlightQuery="совпадений"
      />,
    )
    await flush()

    const body = container.querySelector('[data-testid="markdown-body"]')
    const marks = Array.from(body?.querySelectorAll('mark.search-match') ?? [])
    expect(marks.length).toBeGreaterThan(0)
    expect(marks.some((mark) => mark.textContent === 'совпадений')).toBe(true)
    expect(body?.querySelector('.md-code-body mark')).toBeNull()
  })

  it('renders an unclosed code fence as a code block', async () => {
    await renderMarkdown('Код:\n\n```ts\nconst value = 1')

    const body = container.querySelector('[data-testid="markdown-body"]')
    const code = body?.querySelector('.md-code-body code')
    expect(code).not.toBeNull()
    expect(code?.textContent).toContain('const value = 1')
    expect(body?.textContent).toContain('Код:')
    expect(body?.querySelector('.md-code-lang')?.textContent).toBe('ts')
  })

  it('shows code without highlighting for an unknown language', async () => {
    await renderMarkdown('```brainfuck\n+[>+<-]\n```')

    const body = container.querySelector('[data-testid="markdown-body"]')
    expect(body?.querySelector('.md-code-lang')?.textContent).toBe('brainfuck')
    expect(body?.querySelector('.md-code-body code')?.textContent).toContain('+[>+<-]')
  })

  it('copies code without fences or language label', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    await renderMarkdown('```ts\nconst value = 1\n```')

    const copy = container.querySelector<HTMLButtonElement>('[data-testid="code-copy"]')
    expect(copy).not.toBeNull()
    await act(async () => {
      copy!.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledWith('const value = 1')
    expect(copy?.textContent).toBe('Скопировано')
  })

  it('falls back to raw text and retries when the text changes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    function MaybeBroken({ broken }: { broken: boolean }) {
      if (broken) throw new Error('markdown failed')
      return <span>готово</span>
    }

    act(() => {
      root.render(
        <MarkdownErrorBoundary text="сырой текст">
          <MaybeBroken broken />
        </MarkdownErrorBoundary>,
      )
    })
    expect(container.querySelector('.markdown-fallback')?.textContent).toBe('сырой текст')

    act(() => {
      root.render(
        <MarkdownErrorBoundary text="исправленный текст">
          <MaybeBroken broken={false} />
        </MarkdownErrorBoundary>,
      )
    })
    expect(container.querySelector('.markdown-fallback')).toBeNull()
    expect(container.textContent).toBe('готово')
    error.mockRestore()
  })
})
