export interface WindowRangeInput {
  /** Total number of rows in the list. */
  count: number
  /** Current scroll offset of the viewport. */
  scrollTop: number
  /** Viewport height in pixels. */
  viewport: number
  /** Estimated height for rows without a measurement. */
  estimate: number | ((index: number) => number)
  /** Extra rows rendered above and below the viewport. */
  overscan?: number
  /** Measured row heights keyed by row index. */
  measured?: ReadonlyMap<number, number>
}

export interface WindowRange {
  /** First row index to render (inclusive). */
  start: number
  /** Last row index to render (exclusive). */
  end: number
  /** Height of the spacer above the rendered rows. */
  offsetTop: number
  /** Height of the spacer below the rendered rows. */
  offsetBottom: number
}

function heightAt(
  index: number,
  estimate: number | ((index: number) => number),
  measured: ReadonlyMap<number, number> | undefined,
): number {
  const known = measured?.get(index)
  if (known !== undefined && Number.isFinite(known) && known >= 0) return known
  const value = typeof estimate === 'function' ? estimate(index) : estimate
  return Number.isFinite(value) && value > 0 ? value : 0
}

/**
 * Calculates which rows of a large list should be mounted for the current
 * scroll position. The function is pure: it only reads the provided heights and
 * never touches the DOM, so it can be covered by unit tests.
 */
export function windowRange({
  count,
  scrollTop,
  viewport,
  estimate,
  overscan = 0,
  measured,
}: WindowRangeInput): WindowRange {
  const total = Math.max(0, Math.floor(count))
  const view = Math.max(0, viewport)
  const extra = Math.max(0, Math.floor(overscan))

  if (total === 0) {
    return { start: 0, end: 0, offsetTop: 0, offsetBottom: 0 }
  }

  const height = (index: number) => heightAt(index, estimate, measured)

  let totalHeight = 0
  for (let index = 0; index < total; index += 1) totalHeight += height(index)

  if (totalHeight <= view) {
    return { start: 0, end: total, offsetTop: 0, offsetBottom: 0 }
  }

  const maxScroll = Math.max(0, totalHeight - view)
  const top = Math.max(0, Math.min(scrollTop, maxScroll))
  const bottom = top + view

  let start = total
  let end = total
  let cursor = 0
  let foundStart = false

  for (let index = 0; index < total; index += 1) {
    const rowHeight = height(index)
    const rowBottom = cursor + rowHeight
    if (!foundStart && rowBottom > top) {
      start = index
      foundStart = true
    }
    if (cursor < bottom) end = index + 1
    cursor = rowBottom
  }

  start = Math.max(0, start - extra)
  end = Math.min(total, end + extra)
  if (end < start) end = start

  let offsetTop = 0
  for (let index = 0; index < start; index += 1) offsetTop += height(index)

  let offsetBottom = 0
  for (let index = end; index < total; index += 1) offsetBottom += height(index)

  return { start, end, offsetTop, offsetBottom }
}
