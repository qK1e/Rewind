/**
 * Накопительный разбор JSONL: обрабатывает только завершённые строки,
 * неполный хвост держит до следующего фрагмента.
 */
export class JsonlTailParser {
  private buffer = ''

  /** Возвращает записи из завершённых строк, накопленных после прошлого вызова. */
  push(text: string): unknown[] {
    this.buffer += text
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() ?? ''

    const records: unknown[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        records.push(JSON.parse(trimmed))
      } catch {
        // Повреждённая завершённая строка не должна блокировать остальные.
      }
    }
    return records
  }

  /** Неразобранный хвост (последняя неполная строка). */
  pending(): string {
    return this.buffer
  }

  reset(): void {
    this.buffer = ''
  }
}