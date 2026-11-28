export interface DisplayPathInput {
  selectedPath: string | null
  autoPath: string | null
  autoVisible: boolean
  patchPath: string | null
  filePaths: readonly string[]
  hasContent: (path: string) => boolean
}

/**
 * Выбирает путь для панели кода. Путь, содержимое которого неизвестно,
 * используется только как источник diff активного шага (`patchPath`).
 */
export function resolveDisplayPath({
  selectedPath,
  autoPath,
  autoVisible,
  patchPath,
  filePaths,
  hasContent,
}: DisplayPathInput): string | null {
  if (selectedPath !== null) return selectedPath
  if (autoVisible && autoPath !== null) return autoPath
  if (patchPath !== null) return patchPath
  return filePaths.find((path) => hasContent(path)) ?? null
}

/**
 * Содержимое известно, если файл есть в восстановленной ФС или для него
 * есть состояние «до» активного изменения (например, удаление файла).
 */
export function isContentKnown(
  path: string | null,
  files: ReadonlyMap<string, string>,
  before: string | null,
): boolean {
  return path !== null && (files.has(path) || before !== null)
}
