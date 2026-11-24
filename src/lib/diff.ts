export interface DiffStats {
  added: number
  removed: number
}

function splitLines(text: string): string[] {
  return text.length === 0 ? [] : text.split('\n')
}

export function changedLineNumbers(content: string, before: string): number[] {
  const left = splitLines(before)
  const right = splitLines(content)
  const limit = Math.min(left.length, right.length)

  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < limit - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const first = prefix + 1
  const last = right.length - suffix
  const lines: number[] = []
  for (let line = first; line <= last; line += 1) lines.push(line)
  return lines
}

export function diffLineStats(before: string, after: string): DiffStats {
  const left = before.length === 0 ? [] : before.split('\n')
  const right = after.length === 0 ? [] : after.split('\n')
  const limit = Math.min(left.length, right.length)

  let prefix = 0
  while (prefix < limit && left[prefix] === right[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < limit - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1
  }

  return {
    added: right.length - prefix - suffix,
    removed: left.length - prefix - suffix,
  }
}
