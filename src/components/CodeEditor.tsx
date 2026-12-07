import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { basicSetup } from 'codemirror'
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
  type Range,
} from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { css as cssLanguage } from '@codemirror/lang-css'
import { html as htmlLanguage } from '@codemirror/lang-html'
import { javascript as javascriptLanguage } from '@codemirror/lang-javascript'
import { json as jsonLanguage } from '@codemirror/lang-json'
import { markdown as markdownLanguage } from '@codemirror/lang-markdown'
import { insertEnd, textPatch } from '../core/engine/typing'
import { findMatchRanges } from '../core/search/sessionSearch'

const languageCompartment = new Compartment()

const setChangedLines = StateEffect.define<readonly number[]>()
const setSearchQuery = StateEffect.define<{ query: string; phrase: boolean }>()

function searchDecorations(text: string, query: string, phrase: boolean): DecorationSet {
  const ranges: Array<Range<Decoration>> = findMatchRanges(text, query, phrase).map((range) =>
    Decoration.mark({ class: 'cm-search-match' }).range(range.start, range.end),
  )
  return Decoration.set(ranges, true)
}

interface SearchFieldState {
  query: string
  phrase: boolean
  decorations: DecorationSet
}

const searchField = StateField.define<SearchFieldState>({
  create: () => ({ query: '', phrase: false, decorations: Decoration.none }),
  update(value, transaction) {
    let query = value.query
    let phrase = value.phrase
    for (const effect of transaction.effects) {
      if (effect.is(setSearchQuery)) {
        query = effect.value.query
        phrase = effect.value.phrase
      }
    }
    if (query === value.query && phrase === value.phrase && !transaction.docChanged) {
      return {
        query,
        phrase,
        decorations: value.decorations.map(transaction.changes),
      }
    }
    return {
      query,
      phrase,
      decorations: searchDecorations(transaction.state.doc.toString(), query, phrase),
    }
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
})

const changedLinesField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes)
    for (const effect of transaction.effects) {
      if (!effect.is(setChangedLines)) continue
      const doc = transaction.state.doc
      const ranges = effect.value
        .filter((line) => line >= 1 && line <= doc.lines)
        .map((line) => Decoration.line({ class: 'cm-changed-line' }).range(doc.line(line).from))
      next = Decoration.set(ranges, true)
    }
    return next
  },
  provide: (field) => EditorView.decorations.from(field),
})

const editorTheme = EditorView.theme(
  {
    '&': { backgroundColor: '#0b0f15', color: '#c9d1d9', height: '100%' },
    '.cm-scroller': {
      fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
      fontSize: '12px',
      lineHeight: '1.5',
    },
    '.cm-content': { caretColor: '#58a6ff', padding: '8px 0' },
    '.cm-gutters': { backgroundColor: '#0b0f15', color: '#3d4450', border: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 12px 0 8px' },
    '.cm-activeLine': { backgroundColor: 'rgba(88, 166, 255, 0.04)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#5b6472' },
    '.cm-selectionBackground, ::selection': { backgroundColor: 'rgba(31, 111, 235, 0.33)' },
    '&.cm-focused': { outline: 'none' },
  },
  { dark: true },
)

const highlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: '#8b949e', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#ff7b72' },
  { tag: [tags.string, tags.inserted, tags.processingInstruction], color: '#a5d6ff' },
  { tag: [tags.number, tags.bool, tags.atom, tags.null], color: '#79c0ff' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: '#ffa657' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#d2a8ff' },
  { tag: [tags.definition(tags.name), tags.propertyName], color: '#79c0ff' },
  { tag: [tags.operator, tags.operatorKeyword, tags.regexp, tags.escape], color: '#ff7b72' },
  { tag: [tags.variableName, tags.name], color: '#c9d1d9' },
  { tag: [tags.meta, tags.annotation, tags.modifier], color: '#d2a8ff' },
  { tag: tags.heading, color: '#79c0ff', fontWeight: 'bold' },
  { tag: tags.link, color: '#58a6ff', textDecoration: 'underline' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.invalid, color: '#f85149' },
])

function languageFor(path: string | null): Extension {
  const extension = path?.split('.').pop()?.toLowerCase() ?? ''
  switch (extension) {
    case 'ts':
      return javascriptLanguage({ typescript: true })
    case 'tsx':
      return javascriptLanguage({ typescript: true, jsx: true })
    case 'js':
    case 'mjs':
    case 'cjs':
      return javascriptLanguage()
    case 'jsx':
      return javascriptLanguage({ jsx: true })
    case 'json':
      return jsonLanguage()
    case 'html':
    case 'htm':
    case 'vue':
    case 'svelte':
      return htmlLanguage()
    case 'css':
    case 'scss':
    case 'less':
      return cssLanguage()
    case 'md':
    case 'markdown':
      return markdownLanguage()
    default:
      return []
  }
}

interface CodeEditorProps {
  content: string
  path: string | null
  typing: boolean
  changedLines: readonly number[]
  searchQuery?: string
  searchPhrase?: boolean
}

/**
 * Пропсы стабильны между порциями большого write, поэтому memo избавляет
 * редактор от лишних перерисовок на кадрах, где содержимое не изменилось.
 * Поиск передаётся отдельными пропсами и подсвечивается эффектом CodeMirror.
 */
export const CodeEditor = memo(function CodeEditor({
  content,
  path,
  typing,
  changedLines,
  searchQuery = '',
  searchPhrase = false,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const latest = useRef({ content, path })

  useLayoutEffect(() => {
    latest.current = { content, path }
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const view = new EditorView({
      state: EditorState.create({
        doc: latest.current.content,
        extensions: [
          basicSetup,
          editorTheme,
          syntaxHighlighting(highlightStyle),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          languageCompartment.of(languageFor(latest.current.path)),
          changedLinesField,
          searchField,
        ],
      }),
      parent: host,
    })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === content) return

    const patch = textPatch(current, content)
    if (!typing) {
      view.dispatch({ changes: patch })
      return
    }

    // Позиция прокрутки считается в координатах нового документа, поэтому её
    // нельзя отправлять вместе с changes: CodeMirror маппит эффекты через
    // changeset старого документа и падает, если вставка уходит за его конец.
    view.dispatch({ changes: patch })
    const position = Math.min(insertEnd(patch), view.state.doc.length)
    view.dispatch({
      effects: EditorView.scrollIntoView(position, { y: 'nearest', yMargin: 24 }),
    })
  }, [content, typing])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: languageCompartment.reconfigure(languageFor(path)) })
    view.scrollDOM.scrollTop = 0
  }, [path])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: setChangedLines.of(changedLines) })
  }, [changedLines])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: setSearchQuery.of({ query: searchQuery, phrase: searchPhrase }) })
    const first = findMatchRanges(view.state.doc.toString(), searchQuery, searchPhrase)[0]
    if (!first) return
    view.dispatch({
      effects: EditorView.scrollIntoView(first.start, { y: 'center', yMargin: 24 }),
    })
  }, [searchQuery, searchPhrase, path])

  return <div className="cm-host" ref={hostRef} />
})
