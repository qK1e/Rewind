import {
  Component,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Language } from '@codemirror/language'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { copyCodeText } from '../lib/clipboard'
import { revealText } from '../core/engine/typing'
import { highlightSegments } from '../core/search/sessionSearch'
import {
  highlightCode,
  loadCodeLanguage,
  normalizeCodeLanguage,
  type CodeToken,
} from '../lib/codeHighlight'

const remarkPlugins = [remarkGfm]

// Allow-list строится от схемы rehype-sanitize: недоверенный HTML и атрибуты
// вроде `on*`/`style` не попадают в DOM. Ссылки ограничены безопасными схемами.
const sanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https'],
  },
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), 'target', 'rel'],
  },
}

const rehypePlugins: NonNullable<Options['rehypePlugins']> = [
  [rehypeSanitize, sanitizeSchema],
]

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

interface SearchHighlightOptions {
  query: string
  phrase: boolean
}

/**
 * Подсветка поисковых совпадений в текстовых узлах Markdown. Плагин включён
 * после санитизации: `<mark>` строится из уже проверенного текста, а код
 * (`pre`/`code`) не трогается — у него своя подсветка синтаксиса.
 */
function rehypeSearchHighlight({ query, phrase }: SearchHighlightOptions) {
  const highlightTree = (node: HastNode) => {
    if (!node.children) return
    const next: HastNode[] = []
    for (const child of node.children) {
      if (child.type === 'text' && child.value) {
        const segments = highlightSegments(child.value, query, phrase)
        if (!segments.some((segment) => segment.match)) {
          next.push(child)
          continue
        }
        for (const segment of segments) {
          if (segment.match) {
            next.push({
              type: 'element',
              tagName: 'mark',
              properties: { className: ['search-match'] },
              children: [{ type: 'text', value: segment.text }],
            })
          } else if (segment.text) {
            next.push({ type: 'text', value: segment.text })
          }
        }
        continue
      }
      if (child.type === 'element' && (child.tagName === 'pre' || child.tagName === 'code')) {
        next.push(child)
        continue
      }
      highlightTree(child)
      next.push(child)
    }
    node.children = next
  }
  return (tree: HastNode) => highlightTree(tree)
}

function textOf(children: ReactNode): string {
  return typeof children === 'string' ? children : String(children ?? '')
}

function highlightedContent(tokens: CodeToken[] | null, code: string): ReactNode {
  if (!tokens) return code
  return tokens.map((token, index) =>
    token.className ? (
      <span key={index} className={token.className}>
        {token.text}
      </span>
    ) : (
      token.text
    ),
  )
}

function useHighlightedCode(code: string, rawLanguage: string | null): CodeToken[] | null {
  const language = normalizeCodeLanguage(rawLanguage)
  const [resolved, setResolved] = useState<{ id: string; language: Language } | null>(null)

  useEffect(() => {
    if (!language) return
    let active = true
    void loadCodeLanguage(language).then((loaded) => {
      if (active && loaded) setResolved({ id: language, language: loaded })
    })
    return () => {
      active = false
    }
  }, [language])

  return useMemo(() => {
    if (!language || resolved?.id !== language) return null
    return highlightCode(code, resolved.language)
  }, [code, language, resolved])
}

interface CodeBlockProps {
  code: string
  language: string | null
}

function CodeBlock({ code, language }: CodeBlockProps) {
  const tokens = useHighlightedCode(code, language)
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const copy = () => {
    void copyCodeText(code).then((ok) => {
      if (!ok) return
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    })
  }

  return (
    <div className="md-code">
      <div className="md-code-head">
        <span className="md-code-lang">{language ?? 'текст'}</span>
        <button
          type="button"
          className="md-code-copy"
          onClick={(event) => {
            event.stopPropagation()
            copy()
          }}
          aria-label="Скопировать код"
          data-testid="code-copy"
        >
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>
      <pre className="md-code-body">
        <code>{highlightedContent(tokens, code)}</code>
      </pre>
    </div>
  )
}

function MarkdownCode({ className, children }: { className?: string; children?: ReactNode }) {
  const raw = textOf(children)
  const languageMatch = /language-([\w-]+)/.exec(className ?? '')
  // Ограждённый блок без языка тоже приходит с завершающим переводом строки.
  if (!languageMatch && !raw.includes('\n')) {
    return <code className="md-inline-code">{children}</code>
  }
  return (
    <CodeBlock
      code={raw.replace(/\n$/, '')}
      language={languageMatch ? languageMatch[1] : null}
    />
  )
}

function MarkdownLink({
  href,
  title,
  children,
}: {
  href?: string
  title?: string
  children?: ReactNode
}) {
  return (
    <a
      href={href}
      title={title}
      target="_blank"
      rel="noreferrer noopener"
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </a>
  )
}

function MarkdownImage({
  src,
  alt,
  title,
}: {
  src?: string
  alt?: string
  title?: string
}) {
  const [requested, setRequested] = useState(false)
  const label = alt ? `Показать изображение: ${alt}` : 'Показать изображение'

  if (!src) {
    return <span className="md-image-note">{label}</span>
  }

  // data:-изображения не создают сетевых запросов и безопасны без подтверждения.
  const external = !src.startsWith('data:')
  if (!external || requested) {
    return (
      <img
        className="md-image"
        src={src}
        alt={alt ?? ''}
        title={title}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    )
  }

  return (
    <button
      type="button"
      className="md-image-load"
      onClick={(event) => {
        event.stopPropagation()
        setRequested(true)
      }}
      data-testid="markdown-image-load"
    >
      {label}
    </button>
  )
}

const components: Components = {
  a: MarkdownLink,
  code: MarkdownCode,
  img: MarkdownImage,
  // Блок кода рисует собственный <pre> с заголовком и копированием.
  pre: ({ children }) => <>{children}</>,
}

const MarkdownDocument = memo(function MarkdownDocument({
  text,
  highlightQuery,
  highlightPhrase,
}: {
  text: string
  highlightQuery?: string
  highlightPhrase?: boolean
}) {
  const plugins = useMemo<NonNullable<Options['rehypePlugins']>>(() => {
    if (!highlightQuery) return rehypePlugins
    return [
      ...rehypePlugins,
      [rehypeSearchHighlight, { query: highlightQuery, phrase: highlightPhrase ?? false }],
    ]
  }, [highlightQuery, highlightPhrase])

  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={plugins}
      components={components}
      skipHtml
    >
      {text}
    </ReactMarkdown>
  )
})

interface BoundaryProps {
  text: string
  children: ReactNode
}

interface BoundaryState {
  failed: boolean
  text: string
}

/** Ловит ошибку разбора/рендера и показывает исходный текст сообщения. */
export class MarkdownErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false, text: this.props.text }

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true }
  }

  // Новый текст — новая попытка рендера; прежняя ошибка не залипает навсегда.
  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    if (state.text === props.text) return null
    return { failed: false, text: props.text }
  }

  render() {
    if (this.state.failed) {
      return <p className="markdown-fallback">{this.props.text}</p>
    }
    return this.props.children
  }
}

export interface MarkdownBodyProps {
  text: string
  /** Доля раскрытого текста: при воспроизведении Markdown растёт вместе с ним. */
  fraction?: number
  /** Поисковый запрос: совпадения подсвечиваются прямо в разметке. */
  highlightQuery?: string
  highlightPhrase?: boolean
}

export function MarkdownBody({
  text,
  fraction = 1,
  highlightQuery,
  highlightPhrase = false,
}: MarkdownBodyProps) {
  const revealed = fraction >= 1 ? text : revealText(text, fraction)
  return (
    <div className="markdown-body" data-testid="markdown-body">
      <MarkdownErrorBoundary text={revealed}>
        <MarkdownDocument
          text={revealed}
          highlightQuery={highlightQuery}
          highlightPhrase={highlightPhrase}
        />
      </MarkdownErrorBoundary>
    </div>
  )
}
