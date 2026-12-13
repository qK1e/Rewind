import { describe, expect, it } from 'vitest'
import type { Comment } from '../../model'
import {
  MAX_COMMENT_TEXT_LENGTH,
  MAX_COMMENTS_PER_SHARE,
  changeComments,
  commentKey,
  commentStepCounts,
  coerceComments,
  fileCommentCounts,
  normalizeCommentText,
  sanitizeCommentTarget,
  sanitizeCommentText,
  stepComments,
} from '../comments'

function comment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 'c1',
    target: { kind: 'step', eventId: 'e1' },
    text: 'текст',
    createdAt: 1_000,
    ...overrides,
  }
}

describe('normalizeCommentText', () => {
  it('обрезает пробелы и ограничивает длину', () => {
    expect(normalizeCommentText('  привет  ')).toBe('привет')
    const long = 'x'.repeat(MAX_COMMENT_TEXT_LENGTH + 50)
    expect(normalizeCommentText(long)).toHaveLength(MAX_COMMENT_TEXT_LENGTH)
  })
})

describe('sanitizeCommentText', () => {
  it('сворачивает домашние каталоги', () => {
    expect(sanitizeCommentText('C:\\Users\\anna\\secret.txt')).toBe('~\\secret.txt')
    expect(sanitizeCommentText('/home/anna/secret.txt')).toBe('~/secret.txt')
    expect(sanitizeCommentText('/Users/anna/secret.txt')).toBe('~/secret.txt')
  })

  it('сокращает локальные абсолютные пути до имени файла', () => {
    expect(sanitizeCommentText('см. D:\\work\\shop\\src\\cart.ts дальше')).toBe(
      'см. cart.ts дальше',
    )
    expect(sanitizeCommentText('путь /opt/app/config.json тут')).toBe('путь config.json тут')
  })

  it('не портит слова со слэшем', () => {
    expect(sanitizeCommentText('и/или подумать')).toBe('и/или подумать')
  })
})

describe('sanitizeCommentTarget', () => {
  it('приводит путь изменения к переносимому виду', () => {
    expect(
      sanitizeCommentTarget({ kind: 'change', eventId: 'e1', path: 'C:\\tmp\\a.ts' }),
    ).toEqual({ kind: 'change', eventId: 'e1', path: 'a.ts' })
    expect(sanitizeCommentTarget({ kind: 'step', eventId: 'e1' })).toEqual({
      kind: 'step',
      eventId: 'e1',
    })
  })
})

describe('coerceComments', () => {
  it('читает ответ сервиса и приводит время из ISO-строки', () => {
    const comments = coerceComments([
      {
        id: 'c1',
        target: { kind: 'step', eventId: 'e1' },
        text: ' привет ',
        createdAt: '2026-12-13T10:00:00.000Z',
        author: 'Анна',
      },
    ])
    expect(comments).toHaveLength(1)
    expect(comments[0].text).toBe('привет')
    expect(comments[0].createdAt).toBe(Date.parse('2026-12-13T10:00:00.000Z'))
    expect(comments[0].author).toBe('Анна')
  })

  it('пропускает битые записи и схлопывает дубликаты', () => {
    const comments = coerceComments([
      { id: 'c1', target: { kind: 'step', eventId: 'e1' }, text: 'a', createdAt: 1 },
      { id: 'c1', target: { kind: 'step', eventId: 'e1' }, text: 'b', createdAt: 2 },
      { id: '', target: { kind: 'step', eventId: 'e1' }, text: 'x', createdAt: 3 },
      { id: 'c2', target: { kind: 'change', eventId: 'e2' }, text: 'x', createdAt: 4 },
      { id: 'c3', target: { kind: 'step', eventId: 'e3' }, text: 'x', createdAt: 5 },
      'nope',
    ])
    expect(comments.map((entry) => entry.id).sort()).toEqual(['c1', 'c3'])
  })

  it('не читает не-массив', () => {
    expect(coerceComments(null)).toEqual([])
    expect(coerceComments({})).toEqual([])
  })

  it('ограничивает число комментариев', () => {
    const many = Array.from({ length: MAX_COMMENTS_PER_SHARE + 20 }, (_, index) => ({
      id: `c${index}`,
      target: { kind: 'step', eventId: 'e1' },
      text: 'x',
      createdAt: index,
    }))
    expect(coerceComments(many)).toHaveLength(MAX_COMMENTS_PER_SHARE)
  })
})

describe('выборки и счётчики', () => {
  const comments: Comment[] = [
    comment({ id: 'c1', target: { kind: 'step', eventId: 'e1' }, createdAt: 1 }),
    comment({ id: 'c2', target: { kind: 'change', eventId: 'e1', path: 'src/a.ts' }, createdAt: 2 }),
    comment({ id: 'c3', target: { kind: 'change', eventId: 'e2', path: 'src/a.ts' }, createdAt: 3 }),
    comment({ id: 'c4', target: { kind: 'step', eventId: 'e2' }, createdAt: 4 }),
  ]

  it('выбирает комментарии шага и изменения', () => {
    expect(stepComments(comments, 'e1').map((entry) => entry.id)).toEqual(['c1'])
    expect(changeComments(comments, 'e1', 'src/a.ts').map((entry) => entry.id)).toEqual(['c2'])
    expect(changeComments(comments, 'e1', null)).toEqual([])
  })

  it('считает комментарии по файлам и шагам', () => {
    expect(fileCommentCounts(comments).get('src/a.ts')).toBe(2)
    expect(commentStepCounts(comments).get('e1')).toBe(2)
    expect(commentStepCounts(comments).get('e2')).toBe(2)
  })

  it('даёт стабильный ключ цели', () => {
    expect(commentKey(comments[1])).toBe('change:e1:src/a.ts')
  })
})
