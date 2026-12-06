import { describe, expect, it } from 'vitest'
import { buildReplay } from '../engine/replay'
import type { Session } from '../model'
import {
  buildSearchIndex,
  countMatches,
  findMatchRanges,
  highlightSegments,
  searchSession,
} from '../search/sessionSearch'

function dialogueSession(): Session {
  return {
    version: 1,
    id: 'search-dialogue',
    source: 'generic',
    title: 'Поиск по диалогу',
    events: [
      {
        id: 'event-user',
        ts: 0,
        kind: 'user_message',
        text: 'Add configurable step to Counter',
      },
      {
        id: 'event-assistant',
        ts: 1000,
        kind: 'assistant_message',
        text: 'Counter now increments by the configured step',
      },
      {
        id: 'event-reasoning',
        ts: 2000,
        kind: 'reasoning',
        text: 'Need to update Counter carefully',
      },
      {
        id: 'event-tool',
        ts: 3000,
        kind: 'tool',
        callId: 'call-tool',
        tool: { name: 'bash', command: 'npm test -- --run' },
        status: 'completed',
        output: 'All Counter tests passed',
      },
    ],
  }
}

function fileSession(): Session {
  const first = 'export const value = 1\n'
  const second = 'export const value = 2\n'
  return {
    version: 1,
    id: 'search-files',
    source: 'generic',
    title: 'Поиск по файлам',
    events: [
      {
        id: 'write',
        ts: 0,
        kind: 'tool',
        callId: 'call-write',
        tool: { name: 'write_file', path: 'src/Counter.tsx', content: first },
        status: 'completed',
        output: 'File written',
      },
      {
        id: 'edit',
        ts: 1000,
        kind: 'tool',
        callId: 'call-edit',
        tool: {
          name: 'edit_file',
          path: 'src/Counter.tsx',
          oldString: '1',
          newString: '2',
          replaceAll: false,
        },
        status: 'completed',
        output: 'Edit applied',
      },
    ],
    fsDeltas: [
      {
        eventId: 'write',
        files: [{ path: 'src/Counter.tsx', kind: 'create', before: null, after: first }],
      },
      {
        eventId: 'edit',
        files: [{ path: 'src/Counter.tsx', kind: 'modify', before: first, after: second }],
      },
    ],
  }
}

describe('session search index', () => {
  it('ищет по диалогу без учёта регистра и индексирует вывод инструментов', () => {
    const index = buildSearchIndex(buildReplay(dialogueSession()))
    const result = searchSession(index, 'cOuNtEr')

    expect(result.totalHits).toBe(4)
    expect(result.totalMatches).toBe(4)
    expect(result.hits.map((hit) => hit.scope)).toEqual([
      'dialogue',
      'dialogue',
      'dialogue',
      'dialogue',
    ])
    expect(
      result.hits.some((hit) => hit.scope === 'dialogue' && hit.field === 'user'),
    ).toBe(true)
    expect(result.hits.some((hit) => hit.scope === 'dialogue' && hit.field === 'tool')).toBe(true)
  })

  it('требует все слова обычного запроса и ищет точную фразу отдельно', () => {
    const index = buildSearchIndex(buildReplay(dialogueSession()))

    const allWords = searchSession(index, 'counter tests')
    expect(allWords.totalHits).toBe(1)
    expect(allWords.hits[0].scope === 'dialogue' && allWords.hits[0].field).toBe('tool')

    const exact = searchSession(index, 'counter tests', { phrase: true })
    expect(exact.totalHits).toBe(1)

    const wrongOrder = searchSession(index, 'tests counter', { phrase: true })
    expect(wrongOrder.totalHits).toBe(0)
  })

  it('не индексирует команду инструмента, если её нет в выводе', () => {
    const index = buildSearchIndex(buildReplay(dialogueSession()))
    const result = searchSession(index, 'npm test')
    expect(result.totalHits).toBe(0)
  })

  it('возвращает версию файла на шаге и текущее состояние', () => {
    const index = buildSearchIndex(buildReplay(fileSession()))

    const oldVersion = searchSession(index, 'value = 1')
    expect(oldVersion.totalHits).toBe(1)
    const oldHit = oldVersion.hits[0]
    expect(oldHit.scope).toBe('files')
    if (oldHit.scope !== 'files') throw new Error('expected a file hit')
    expect(oldHit.stepIndex).toBe(0)
    expect(oldHit.current).toBe(false)

    const currentVersion = searchSession(index, 'value = 2')
    expect(currentVersion.totalHits).toBe(1)
    const currentHit = currentVersion.hits[0]
    expect(currentHit.scope).toBe('files')
    if (currentHit.scope !== 'files') throw new Error('expected a file hit')
    expect(currentHit.stepIndex).toBe(1)
    expect(currentHit.current).toBe(true)
  })

  it('не дублирует одинаковые версии файла подряд', () => {
    const session = fileSession()
    session.fsDeltas = [
      {
        eventId: 'write',
        files: [
          {
            path: 'src/Counter.tsx',
            kind: 'create',
            before: null,
            after: 'same\n',
          },
        ],
      },
      {
        eventId: 'edit',
        files: [
          {
            path: 'src/Counter.tsx',
            kind: 'modify',
            before: 'same\n',
            after: 'same\n',
          },
        ],
      },
    ]
    const index = buildSearchIndex(buildReplay(session))
    expect(index.files).toHaveLength(1)
    expect(index.files[0].stepIndex).toBe(0)
    expect(index.files[0].current).toBe(true)
  })

  it('ограничивает результаты шагами текущего фильтра', () => {
    const index = buildSearchIndex(buildReplay(dialogueSession()))
    const allowed = new Set([3])
    const result = searchSession(index, 'counter', { allowedSteps: allowed })
    expect(result.totalHits).toBe(1)
    expect(result.hits[0].stepIndex).toBe(3)
  })

  it('сортирует результаты по релевантности и порядку шагов', () => {
    const index = buildSearchIndex(buildReplay(dialogueSession()))
    const result = searchSession(index, 'counter')
    for (let position = 1; position < result.hits.length; position += 1) {
      expect(result.hits[position - 1].score).toBeGreaterThanOrEqual(result.hits[position].score)
    }
    expect(result.hits[0].scope === 'dialogue' && result.hits[0].field).toBe('assistant')
    expect(result.hits.map((hit) => hit.stepIndex)).toEqual([1, 0, 2, 3])
  })
})

describe('search highlighting', () => {
  it('подсвечивает все вхождения без учёта регистра', () => {
    const segments = highlightSegments('Counter counter COUNTER', 'counter')
    expect(segments.filter((segment) => segment.match)).toHaveLength(3)
    expect(segments.map((segment) => segment.text).join('')).toBe('Counter counter COUNTER')
    expect(countMatches('Counter counter COUNTER', 'counter')).toBe(3)
  })

  it('объединяет пересекающиеся вхождения слов', () => {
    const segments = highlightSegments('countercounter', 'count counter')
    expect(segments.filter((segment) => segment.match)).toHaveLength(1)
    expect(segments[0].text).toBe('countercounter')
  })

  it('возвращает диапазоны для подсветки каждого слова', () => {
    const ranges = findMatchRanges('alpha beta alpha', 'alpha beta')
    expect(ranges).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 10 },
      { start: 11, end: 16 },
    ])
  })

  it('в режиме точной фразы ищет непрерывную последовательность', () => {
    expect(countMatches('the quick brown fox', 'quick brown', true)).toBe(1)
    expect(countMatches('the quick brown fox', 'quick fox', true)).toBe(0)
    expect(highlightSegments('the quick brown fox', 'quick fox', true)).toEqual([
      { text: 'the quick brown fox', match: false },
    ])
  })
})
