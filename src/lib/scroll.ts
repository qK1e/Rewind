export const SCROLL_BOTTOM_THRESHOLD = 32

export interface ScrollMetrics {
  scrollHeight: number
  scrollTop: number
  clientHeight: number
}

export function isNearBottom(
  metrics: ScrollMetrics,
  threshold = SCROLL_BOTTOM_THRESHOLD,
): boolean {
  const distance = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight
  return distance <= threshold
}

export function scrollToBottom(element: HTMLElement): void {
  element.scrollTop = element.scrollHeight
}
