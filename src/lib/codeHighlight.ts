import type { Language } from '@codemirror/language'
import { classHighlighter, highlightTree } from '@lezer/highlight'

export interface CodeToken {
  text: string
  className?: string
}

type LanguageLoader = () => Promise<Language>

const languageAliases: Record<string, string> = {
  cjs: 'js',
  css: 'css',
  htm: 'html',
  html: 'html',
  js: 'js',
  javascript: 'js',
  json: 'json',
  jsx: 'jsx',
  less: 'css',
  markdown: 'md',
  md: 'md',
  mjs: 'js',
  scss: 'css',
  ts: 'ts',
  tsx: 'tsx',
  typescript: 'ts',
  xml: 'html',
}

const languageLoaders: Record<string, LanguageLoader> = {
  css: async () => (await import('@codemirror/lang-css')).css().language,
  html: async () => (await import('@codemirror/lang-html')).html().language,
  js: async () => (await import('@codemirror/lang-javascript')).javascript().language,
  jsx: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ jsx: true }).language,
  json: async () => (await import('@codemirror/lang-json')).json().language,
  md: async () => (await import('@codemirror/lang-markdown')).markdown().language,
  ts: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ typescript: true }).language,
  tsx: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ jsx: true, typescript: true }).language,
}

const languageCache = new Map<string, Promise<Language | null>>()

/** Приводит подпись языка из блока кода к известному идентификатору. */
export function normalizeCodeLanguage(raw: string | null | undefined): string | null {
  if (!raw) return null
  return languageAliases[raw.trim().toLowerCase()] ?? null
}

/**
 * Загружает Lezer-парсер для языка. Неизвестный язык даёт `null`, а не ошибку:
 * блок кода в этом случае показывается без подсветки.
 */
export function loadCodeLanguage(raw: string | null | undefined): Promise<Language | null> {
  const language = normalizeCodeLanguage(raw)
  if (!language) return Promise.resolve(null)

  const cached = languageCache.get(language)
  if (cached) return cached

  const loader = languageLoaders[language]
  if (!loader) return Promise.resolve(null)

  const loading = loader().catch(() => null)
  languageCache.set(language, loading)
  return loading
}

/** Разбивает код на куски с CSS-классами подсветки. */
export function highlightCode(code: string, language: Language): CodeToken[] {
  const tokens: CodeToken[] = []
  let position = 0

  highlightTree(language.parser.parse(code), classHighlighter, (from, to, className) => {
    if (from > position) tokens.push({ text: code.slice(position, from) })
    tokens.push({ className, text: code.slice(from, to) })
    position = to
  })

  if (position < code.length) tokens.push({ text: code.slice(position) })
  return tokens
}

