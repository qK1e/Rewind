export function clamp01(value: number): number {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (index < limit && a.charCodeAt(index) === b.charCodeAt(index)) index += 1
  return index
}

function commonSuffixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (
    index < limit &&
    a.charCodeAt(a.length - 1 - index) === b.charCodeAt(b.length - 1 - index)
  ) {
    index += 1
  }
  return index
}

export interface TextPatch {
  from: number
  to: number
  insert: string
}

export function textPatch(current: string, next: string): TextPatch {
  const prefix = commonPrefixLength(current, next)
  const suffix = commonSuffixLength(current.slice(prefix), next.slice(prefix))
  return {
    from: prefix,
    to: current.length - suffix,
    insert: next.slice(prefix, next.length - suffix),
  }
}

export function insertEnd(patch: TextPatch): number {
  return patch.from + patch.insert.length
}

export function typedContent(before: string, after: string, fraction: number): string {
  const progress = clamp01(fraction)
  if (progress >= 1) return after

  const prefix = commonPrefixLength(before, after)
  const suffix = commonSuffixLength(before.slice(prefix), after.slice(prefix))
  const insertedLength = after.length - prefix - suffix
  const typed = Math.floor(insertedLength * progress)
  const tail = suffix > 0 ? after.slice(after.length - suffix) : ''
  return after.slice(0, prefix + typed) + tail
}

export function revealText(text: string, fraction: number): string {
  const progress = clamp01(fraction)
  if (progress >= 1) return text
  return text.slice(0, Math.floor(text.length * progress))
}
