import { describe, expect, it } from 'vitest'
import {
  formatCost,
  formatDuration,
  formatTokenCount,
  sessionMetricsLabel,
  sessionUsageParts,
} from '../sessionMetrics'

describe('formatTokenCount', () => {
  it('сжимает тысячи и миллионы', () => {
    expect(formatTokenCount(0)).toBe('0')
    expect(formatTokenCount(512)).toBe('512')
    expect(formatTokenCount(1_000)).toBe('1k')
    expect(formatTokenCount(1_234)).toBe('1.2k')
    expect(formatTokenCount(83_576)).toBe('83.6k')
    expect(formatTokenCount(1_234_567)).toBe('1.2M')
  })
})

describe('formatCost', () => {
  it('скрывает ноль и нечисловые значения', () => {
    expect(formatCost(undefined)).toBe('')
    expect(formatCost(0)).toBe('')
    expect(formatCost(Number.NaN)).toBe('')
  })

  it('показывает стоимость в единицах провайдера', () => {
    expect(formatCost(0.022297)).toBe('0.0223')
    expect(formatCost(1.5)).toBe('1.5')
    expect(formatCost(0.0005)).toBe('0.0005')
  })
})

describe('formatDuration', () => {
  it('форматирует секунды, минуты и часы', () => {
    expect(formatDuration(undefined)).toBe('')
    expect(formatDuration(0)).toBe('')
    expect(formatDuration(1_200)).toBe('1.2 с')
    expect(formatDuration(125_000)).toBe('2 мин 5 с')
    expect(formatDuration(3_600_000)).toBe('1 ч')
    expect(formatDuration(3_780_000)).toBe('1 ч 3 мин')
  })
})

describe('sessionUsageParts', () => {
  it('показывает только ненулевые значения', () => {
    expect(sessionUsageParts(undefined)).toEqual([])
    expect(
      sessionUsageParts({
        inputTokens: 83_576,
        outputTokens: 1_973,
        reasoningTokens: 0,
        cacheReadTokens: 428_544,
        cost: 0.0222,
      }),
    ).toEqual(['↓ 83.6k', '↑ 2k', '⟲ 428.5k', '0.0222'])
  })
})

describe('sessionMetricsLabel', () => {
  it('собирает расход, длительность и объём', () => {
    expect(
      sessionMetricsLabel({
        usage: { inputTokens: 1_000, outputTokens: 500, cost: 0.5 },
        durationMs: 12_300,
        stepCount: 5,
        toolCount: 3,
      }),
    ).toBe('↓ 1k · ↑ 500 · 0.5 · 12.3 с · 5 шагов · 3 вызова')
  })

  it('возвращает пустую строку без известных значений', () => {
    expect(sessionMetricsLabel({})).toBe('')
    expect(sessionMetricsLabel({ usage: { inputTokens: 0 }, durationMs: 0 })).toBe('')
  })

  it('склоняет число шагов и вызовов', () => {
    expect(sessionMetricsLabel({ stepCount: 1 })).toBe('1 шаг')
    expect(sessionMetricsLabel({ stepCount: 2 })).toBe('2 шага')
    expect(sessionMetricsLabel({ stepCount: 11 })).toBe('11 шагов')
    expect(sessionMetricsLabel({ toolCount: 21 })).toBe('21 вызов')
  })
})
