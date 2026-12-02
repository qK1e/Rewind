import { describe, expect, it } from 'vitest'
import { parseShareRoute, shareViewerBaseUrl } from '../shareRoute'

describe('parseShareRoute', () => {
  it('распознаёт ссылку на опубликованную сессию', () => {
    expect(parseShareRoute(`/s/${'a'.repeat(22)}`)).toEqual({ id: 'a'.repeat(22) })
    expect(parseShareRoute(`/s/${'a'.repeat(22)}/`)).toEqual({ id: 'a'.repeat(22) })
    expect(parseShareRoute('/s/demo')).toEqual({ id: 'demo' })
  })

  it('не принимает посторонние пути', () => {
    expect(parseShareRoute('/')).toBeNull()
    expect(parseShareRoute('/s/')).toBeNull()
    expect(parseShareRoute('/s/a/b')).toBeNull()
    expect(parseShareRoute('/sessions/demo')).toBeNull()
    expect(parseShareRoute('/share/demo')).toBeNull()
    expect(parseShareRoute('/index.html')).toBeNull()
  })
})

describe('shareViewerBaseUrl', () => {
  it('использует origin страницы просмотра', () => {
    expect(shareViewerBaseUrl('https://share.example')).toBe('https://share.example')
  })
})
