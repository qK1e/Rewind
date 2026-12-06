import type { Replay } from '../engine/replay'
import { normalizePath } from '../engine/virtualFs'
import type { SessionEvent } from '../model'

export type SearchScope = 'all' | 'dialogue' | 'files'
export type DialogueField = 'user' | 'assistant' | 'reasoning' | 'tool'

export interface DialogueSearchHit {
  id: string
  scope: 'dialogue'
  field: DialogueField
  stepIndex: number
  startMs: number
  eventId: string
  count: number
  snippet: string
  score: number
}

export interface FileSearchHit {
  id: string
  scope: 'files'
  path: string
  stepIndex: number
  startMs: number
  count: number
  snippet: string
  score: number
  current: boolean
}

export type SearchHit = DialogueSearchHit | FileSearchHit

interface DialogueDocument {
  stepIndex: number
  startMs: number
  eventId: string
  field: DialogueField
  text: string
}

interface FileDocument {
  path: string
  stepIndex: number
  startMs: number
  text: string
  current: boolean
}

export interface SessionSearchIndex {
  dialogue: DialogueDocument[]
  files: FileDocument[]
}

export interface SearchOptions {
  phrase?: boolean
  scope?: SearchScope
  /** Шаги, доступные в текущем фильтре (режим «Только правки»). */
  allowedSteps?: ReadonlySet<number> | null
  limit?: number
}

export interface SearchResults {
  hits: SearchHit[]
  /** Общее число совпадений во всех подходящих документах до обрезки. */
  totalMatches: number
  /** Общее число подходящих документов до обрезки. */
  totalHits: number
  truncated: boolean
}

export interface HighlightSegment {
  text: string
  match: boolean
}

export const SEARCH_RESULT_LIMIT = 200

const EMPTY_RESULTS: SearchResults = {
  hits: [],
  totalMatches: 0,
  totalHits: 0,
  truncated: false,
}

const FIELD_WEIGHT: Record<DialogueField, number> = {
  user: 60,
  assistant: 50,
  reasoning: 40,
  tool: 30,
}

const FILE_WEIGHT = 70
const SNIPPET_RADIUS = 60

interface CompiledQuery {
  terms: string[]
  phrase: boolean
}

function dialogueField(event: SessionEvent): DialogueField | null {
  switch (event.kind) {
    case 'user_message':
      return 'user'
    case 'assistant_message':
      return 'assistant'
    case 'reasoning':
      return 'reasoning'
    case 'tool':
      return 'tool'
  }
}

function dialogueText(event: SessionEvent): string {
  if (event.kind === 'tool') return event.output ?? ''
  return event.text
}

/**
 * Строит индекс один раз по готовому `Replay`: диалоговые документы и версии
 * файлов на шагах. Функция не трогает исходную сессию и не копирует формат.
 */
export function buildSearchIndex(replay: Replay): SessionSearchIndex {
  const dialogue: DialogueDocument[] = []
  for (let index = 0; index < replay.steps.length; index += 1) {
    const step = replay.steps[index]
    const event = step.event
    const text = dialogueText(event)
    if (!text) continue
    const field = dialogueField(event)
    if (!field) continue
    dialogue.push({
      stepIndex: index,
      startMs: step.startMs,
      eventId: event.id,
      field,
      text,
    })
  }

  const files: FileDocument[] = []
  const contents = new Map<string, string>()
  const lastByPath = new Map<string, FileDocument>()
  const lastRecorded = new Map<string, string>()

  const record = (
    rawPath: string,
    text: string,
    stepIndex: number,
    startMs: number,
    current = false,
  ): void => {
    if (!text) return
    const path = normalizePath(rawPath)
    const previous = lastRecorded.get(path)
    if (previous === text) {
      if (current) {
        const last = lastByPath.get(path)
        if (last) last.current = true
      }
      return
    }
    const document: FileDocument = { path, stepIndex, startMs, text, current }
    files.push(document)
    lastByPath.set(path, document)
    lastRecorded.set(path, text)
  }

  replay.steps.forEach((step, index) => {
    if (step.seed) {
      const path = normalizePath(step.seed.path)
      contents.set(path, step.seed.content)
      record(path, step.seed.content, index, step.startMs)
    }

    const deltaPaths = new Set(
      (step.fsDelta?.files ?? []).map((file) => normalizePath(file.path)),
    )
    if (step.fs && !step.conflict && !deltaPaths.has(normalizePath(step.fs.path))) {
      const path = normalizePath(step.fs.path)
      contents.set(path, step.fs.after)
      record(path, step.fs.after, index, step.startMs)
    }

    if (step.fsDelta) {
      for (const file of step.fsDelta.files) {
        const path = normalizePath(file.path)
        if (file.kind === 'delete' || file.after === null) {
          contents.delete(path)
          continue
        }
        if (file.binary) continue
        contents.set(path, file.after)
        record(path, file.after, index, step.startMs)
      }
    }
  })

  const lastIndex = replay.steps.length - 1
  const lastStart = lastIndex >= 0 ? replay.steps[lastIndex].startMs : 0
  for (const [path, text] of contents) {
    record(path, text, Math.max(0, lastIndex), lastStart, true)
  }

  return { dialogue, files }
}

function compileQuery(query: string, phrase: boolean): CompiledQuery | null {
  const trimmed = query.trim()
  if (!trimmed) return null
  if (phrase) return { terms: [trimmed], phrase: true }
  const terms = [...new Set(trimmed.split(/\s+/).filter(Boolean))]
  return terms.length > 0 ? { terms, phrase: false } : null
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let index = haystack.indexOf(needle)
  while (index !== -1) {
    count += 1
    index = haystack.indexOf(needle, index + needle.length)
  }
  return count
}

function firstMatchIndex(lower: string, terms: readonly string[]): number {
  let result = -1
  for (const term of terms) {
    const index = lower.indexOf(term.toLowerCase())
    if (index >= 0 && (result < 0 || index < result)) result = index
  }
  return result
}

function matchDocument(
  text: string,
  compiled: CompiledQuery,
): { count: number; first: number } | null {
  const lower = text.toLowerCase()
  if (compiled.phrase) {
    const count = countOccurrences(lower, compiled.terms[0].toLowerCase())
    return count > 0 ? { count, first: lower.indexOf(compiled.terms[0].toLowerCase()) } : null
  }

  let count = 0
  for (const term of compiled.terms) {
    const occurrences = countOccurrences(lower, term.toLowerCase())
    if (occurrences === 0) return null
    count += occurrences
  }
  return { count, first: firstMatchIndex(lower, compiled.terms) }
}

function buildSnippet(text: string, first: number, length: number): string {
  const from = Math.max(0, first - SNIPPET_RADIUS)
  const to = Math.min(text.length, first + length + SNIPPET_RADIUS)
  const prefix = from > 0 ? '…' : ''
  const suffix = to < text.length ? '…' : ''
  return `${prefix}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${suffix}`
}

function scoreMatch(
  weight: number,
  count: number,
  first: number,
  textLength: number,
): number {
  const startBonus = first === 0 ? 30 : first > 0 && first < 80 ? 12 : 0
  const countBonus = Math.min(count, 10)
  const lengthPenalty = textLength > 0 ? Math.min(10, Math.floor(textLength / 20_000)) : 0
  return weight + startBonus + countBonus - lengthPenalty
}

function scopeIncludes(scope: SearchScope, hitScope: 'dialogue' | 'files'): boolean {
  return scope === 'all' || scope === hitScope
}

/**
 * Ищет по уже построенному индексу. Регистр не важен; в обычном режиме все
 * слова запроса должны присутствовать, в режиме точной фразы — идти подряд.
 */
export function searchSession(
  index: SessionSearchIndex | null,
  query: string,
  options: SearchOptions = {},
): SearchResults {
  if (!index) return EMPTY_RESULTS
  const compiled = compileQuery(query, options.phrase ?? false)
  if (!compiled) return EMPTY_RESULTS

  const scope = options.scope ?? 'all'
  const allowedSteps = options.allowedSteps ?? null
  const limit = Math.max(1, options.limit ?? SEARCH_RESULT_LIMIT)
  const hits: SearchHit[] = []
  let totalMatches = 0
  let totalHits = 0

  if (scopeIncludes(scope, 'dialogue')) {
    for (const document of index.dialogue) {
      if (allowedSteps && !allowedSteps.has(document.stepIndex)) continue
      const match = matchDocument(document.text, compiled)
      if (!match) continue
      totalHits += 1
      totalMatches += match.count
      const firstTerm = compiled.terms[0]
      hits.push({
        id: `dialogue:${document.eventId}:${document.field}`,
        scope: 'dialogue',
        field: document.field,
        stepIndex: document.stepIndex,
        startMs: document.startMs,
        eventId: document.eventId,
        count: match.count,
        snippet: buildSnippet(document.text, match.first, firstTerm.length),
        score: scoreMatch(
          FIELD_WEIGHT[document.field],
          match.count,
          match.first,
          document.text.length,
        ),
      })
    }
  }

  if (scopeIncludes(scope, 'files')) {
    for (const document of index.files) {
      if (allowedSteps && !allowedSteps.has(document.stepIndex)) continue
      const match = matchDocument(document.text, compiled)
      if (!match) continue
      totalHits += 1
      totalMatches += match.count
      const firstTerm = compiled.terms[0]
      hits.push({
        id: `file:${document.path}:${document.stepIndex}`,
        scope: 'files',
        path: document.path,
        stepIndex: document.stepIndex,
        startMs: document.startMs,
        count: match.count,
        snippet: buildSnippet(document.text, match.first, firstTerm.length),
        score: scoreMatch(FILE_WEIGHT, match.count, match.first, document.text.length),
        current: document.current,
      })
    }
  }

  hits.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    if (left.stepIndex !== right.stepIndex) return left.stepIndex - right.stepIndex
    return left.id.localeCompare(right.id)
  })

  return {
    hits: hits.slice(0, limit),
    totalMatches,
    totalHits,
    truncated: hits.length > limit,
  }
}

/** Диапазоны совпадений запроса в тексте: объединённые и отсортированные. */
export interface MatchRange {
  start: number
  end: number
}

export function findMatchRanges(
  text: string,
  query: string,
  phrase = false,
): MatchRange[] {
  if (!text) return []
  const compiled = compileQuery(query, phrase)
  if (!compiled) return []

  const lower = text.toLowerCase()
  const ranges: Array<[number, number]> = []
  for (const term of compiled.terms) {
    const needle = term.toLowerCase()
    if (!needle) continue
    let index = lower.indexOf(needle)
    while (index !== -1) {
      ranges.push([index, index + needle.length])
      index = lower.indexOf(needle, index + needle.length)
    }
  }
  if (ranges.length === 0) return []

  ranges.sort((left, right) => left[0] - right[0] || right[1] - left[1])
  const merged: MatchRange[] = []
  for (const [start, end] of ranges) {
    const last = merged.at(-1)
    if (last && start <= last.end) {
      last.end = Math.max(last.end, end)
    } else {
      merged.push({ start, end })
    }
  }
  return merged
}

/** Разбивает текст на обычные и совпадающие сегменты для подсветки. */
export function highlightSegments(
  text: string,
  query: string,
  phrase = false,
): HighlightSegment[] {
  if (!text) return []
  const ranges = findMatchRanges(text, query, phrase)
  if (ranges.length === 0) return [{ text, match: false }]

  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const { start, end } of ranges) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false })
  return segments
}

/** Число вхождений запроса в текст по тем же правилам, что и у поиска. */
export function countMatches(text: string, query: string, phrase = false): number {
  const compiled = compileQuery(query, phrase)
  if (!compiled) return 0
  const match = matchDocument(text, compiled)
  return match?.count ?? 0
}
