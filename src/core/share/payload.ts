import { SESSION_FORMAT_VERSION, type Session } from '../model'
import { sanitizeSession, serializeSession } from '../export/sessionExport'

/**
 * Публичный контракт переносимой сессии для share-сервиса и экспорта.
 * Схема `session.v1` общая для обоих сценариев и здесь не меняется.
 */
export type SharePayload = Session

export const SHARE_PAYLOAD_VERSION = SESSION_FORMAT_VERSION

export { serializeSession }

/**
 * Готовит payload публикации: копия сессии без интерфейсного состояния,
 * локальных путей и служебных идентификаторов. Исходная сессия не мутируется.
 */
export function buildSharePayload(session: Session): SharePayload {
  return sanitizeSession(session)
}

/** Размер payload в байтах UTF-8, а не в символах строки. */
export function payloadByteSize(payload: SharePayload | string): number {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return new TextEncoder().encode(text).byteLength
}

export interface PayloadSizeCheck {
  ok: boolean
  bytes: number
  limitBytes: number
}

/** Preflight-проверка размера до отправки на сервер. */
export function checkPayloadSize(
  payload: SharePayload | string,
  limitBytes: number,
): PayloadSizeCheck {
  const bytes = payloadByteSize(payload)
  return { ok: bytes <= limitBytes, bytes, limitBytes }
}
