export interface DiffStats {
  added: number
  removed: number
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
