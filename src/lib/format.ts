export function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY
const MONTH = 30 * DAY
const YEAR = 365 * DAY

export function formatRelative(ts?: number, now = Date.now()): string {
  if (!ts) return ''
  const diff = ts - now
  if (Math.abs(diff) < MINUTE) return 'только что'

  const formatter = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' })
  const abs = Math.abs(diff)
  const sign = diff < 0 ? -1 : 1
  if (abs < HOUR) return formatter.format(sign * Math.round(abs / MINUTE), 'minute')
  if (abs < DAY) return formatter.format(sign * Math.round(abs / HOUR), 'hour')
  if (abs < WEEK) return formatter.format(sign * Math.round(abs / DAY), 'day')
  if (abs < MONTH) return formatter.format(sign * Math.round(abs / WEEK), 'week')
  if (abs < YEAR) return formatter.format(sign * Math.round(abs / MONTH), 'month')
  return new Date(ts).toLocaleDateString('ru')
}
