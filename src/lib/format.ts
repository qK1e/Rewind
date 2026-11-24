export function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function formatRelative(ts?: number): string {
  if (!ts) return ''
  const date = new Date(ts)
  return date.toLocaleString()
}
