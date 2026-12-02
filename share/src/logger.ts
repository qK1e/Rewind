export interface RequestLogEntry {
  method: string
  path: string
  status: number
  durationMs: number
  id?: string
}

export type RequestLogger = (entry: RequestLogEntry) => void

/**
 * Журнал содержит только метод, путь, статус, id и длительность.
 * Тело сессии, заголовки авторизации и секреты сюда не попадают.
 */
export const stdoutLogger: RequestLogger = (entry) => {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`)
}
