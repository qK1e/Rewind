import type { SessionUsage } from '../core/model'

/** Компактное число токенов: `1234` → `1.2k`, `1234567` → `1.2M`. */
export function formatTokenCount(value: number): string {
  if (!Number.isFinite(value)) return ''
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${oneDecimal(value / 1_000_000)}M`
  if (abs >= 1_000) return `${oneDecimal(value / 1_000)}k`
  return String(Math.round(value))
}

function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/**
 * Стоимость в единицах провайдера (не валюта). Ноль и нечисловые значения
 * не показываются: пустая строка означает «стоимость неизвестна».
 */
export function formatCost(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return ''
  const text = value >= 1 ? value.toFixed(2) : value >= 0.01 ? value.toFixed(4) : value.toPrecision(2)
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

/** Длительность в человекочитаемом виде: `1.2 с`, `2 мин 5 с`, `1 ч 3 мин`. */
export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return ''
  const seconds = ms / 1000
  if (seconds < 60) return `${oneDecimal(seconds)} с`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds - minutes * 60)
  if (minutes < 60) return rest > 0 ? `${minutes} мин ${rest} с` : `${minutes} мин`
  const hours = Math.floor(minutes / 60)
  const tailMinutes = minutes - hours * 60
  return tailMinutes > 0 ? `${hours} ч ${tailMinutes} мин` : `${hours} ч`
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

/**
 * Части строки расхода: токены (только ненулевые значения) и стоимость.
 * Отсутствующие значения не подставляются.
 */
export function sessionUsageParts(usage: SessionUsage | undefined): string[] {
  if (!usage) return []
  const parts: string[] = []
  if (usage.inputTokens) parts.push(`↓ ${formatTokenCount(usage.inputTokens)}`)
  if (usage.outputTokens) parts.push(`↑ ${formatTokenCount(usage.outputTokens)}`)
  if (usage.reasoningTokens) parts.push(`⚡ ${formatTokenCount(usage.reasoningTokens)}`)
  if (usage.cacheReadTokens) parts.push(`⟲ ${formatTokenCount(usage.cacheReadTokens)}`)
  if (usage.cacheWriteTokens) parts.push(`⟳ ${formatTokenCount(usage.cacheWriteTokens)}`)
  const cost = formatCost(usage.cost)
  if (cost) parts.push(cost)
  return parts
}

export interface SessionMetricsInput {
  usage?: SessionUsage
  durationMs?: number
  stepCount?: number
  toolCount?: number
}

/**
 * Строка метрик сессии для шапки. Возвращает пустую строку, если известных
 * значений нет: вызывающая сторона тогда ничего не показывает.
 */
export function sessionMetricsLabel(input: SessionMetricsInput): string {
  const parts = sessionUsageParts(input.usage)
  const duration = formatDuration(input.durationMs)
  if (duration) parts.push(duration)
  if (input.stepCount && input.stepCount > 0) {
    parts.push(`${input.stepCount} ${plural(input.stepCount, 'шаг', 'шага', 'шагов')}`)
  }
  if (input.toolCount && input.toolCount > 0) {
    parts.push(`${input.toolCount} ${plural(input.toolCount, 'вызов', 'вызова', 'вызовов')}`)
  }
  return parts.join(' · ')
}
