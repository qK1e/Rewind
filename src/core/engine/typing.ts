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

/**
 * Минимальный объём вставки, при котором правка считается большим write.
 * Меньшие записи сохраняют прежнюю плавную печать без порций.
 */
export const WRITE_CHUNK_THRESHOLD = 4096

/**
 * Верхняя граница числа порций на шаг. Ограничивает число перестроек
 * содержимого, поэтому редактор не пересобирает файл на каждом кадре.
 */
export const MAX_WRITE_CHUNKS = 60

export interface WriteReveal {
  before: string
  after: string
  from: number
  /** Длина общего хвоста `after`, который показывается всегда. */
  suffix: number
  insert: string
  chunkChars: number
  chunkCount: number
}

export interface WriteRevealSlice {
  content: string
  /** Сколько символов вставки уже раскрыто. */
  revealed: number
  /** Полный размер вставки. */
  total: number
  complete: boolean
}

/**
 * План порционной выдачи большого `write_file`. Возвращает `null`, если
 * вставка короткая: такие шаги продолжают использовать плавный `typedContent`.
 */
export function createWriteReveal(
  before: string,
  after: string,
  chunkThreshold = WRITE_CHUNK_THRESHOLD,
): WriteReveal | null {
  const patch = textPatch(before, after)
  const total = patch.insert.length
  if (total <= chunkThreshold) return null

  const chunkChars = Math.max(1, Math.ceil(total / MAX_WRITE_CHUNKS))
  return {
    before,
    after,
    from: patch.from,
    suffix: after.length - patch.from - patch.insert.length,
    insert: patch.insert,
    chunkChars,
    chunkCount: Math.ceil(total / chunkChars),
  }
}

/**
 * Номер раскрытой порции для доли шага. Округление к ближайшей границе
 * делает конец шага полным даже при перемотке на миллисекунду раньше.
 */
export function writeRevealChunk(plan: WriteReveal, fraction: number): number {
  const chunk = Math.round(clamp01(fraction) * plan.chunkCount)
  return Math.min(plan.chunkCount, Math.max(0, chunk))
}

/** Содержимое файла для выбранной порции. Результат детерминирован. */
export function writeRevealContent(plan: WriteReveal, chunk: number): WriteRevealSlice {
  const safeChunk = Math.min(plan.chunkCount, Math.max(0, Math.floor(chunk)))
  const revealed = Math.min(plan.insert.length, safeChunk * plan.chunkChars)

  if (safeChunk >= plan.chunkCount) {
    return {
      content: plan.after,
      revealed: plan.insert.length,
      total: plan.insert.length,
      complete: true,
    }
  }

  if (safeChunk <= 0) {
    return {
      content: plan.before,
      revealed: 0,
      total: plan.insert.length,
      complete: false,
    }
  }

  const tail = plan.after.slice(plan.after.length - plan.suffix)
  return {
    content: plan.before.slice(0, plan.from) + plan.insert.slice(0, revealed) + tail,
    revealed,
    total: plan.insert.length,
    complete: false,
  }
}
