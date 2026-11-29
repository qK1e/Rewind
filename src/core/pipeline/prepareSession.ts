import { buildClaudeSession, parseClaudeRecords } from '../adapters/claude'
import { buildClaudeDeltas } from '../adapters/claudeDeltas'
import { buildCodexSession, parseCodexRecords } from '../adapters/codex'
import { buildCodexDeltas } from '../adapters/codexPatches'
import { mergeCodexSessions } from '../adapters/codexSubagents'
import { parseSessionText } from '../adapters/generic'
import { parseOpencodeSession } from '../adapters/opencode'
import { buildReplay } from '../engine/replay'
import type { Session, SessionOrigin } from '../model'
import type { PrepareRequest, PreparedSession, PreparedTextFile } from './protocol'

const WSL_PREFIXES = ['\\\\wsl.localhost\\', '\\\\wsl$\\'] as const

export function codexOriginFromPath(path: string): SessionOrigin | undefined {
  if (!path) return undefined
  const normalized = path.replace(/\//g, '\\')
  const lower = normalized.toLowerCase()
  for (const prefix of WSL_PREFIXES) {
    if (!lower.startsWith(prefix)) continue
    const distro = normalized.slice(prefix.length).split('\\')[0]
    return distro ? { platform: 'wsl', distro } : { platform: 'wsl' }
  }
  return { platform: 'windows' }
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || 'session'
}

function buildCodexFileSession(fileName: string, text: string): Session {
  return buildCodexRecordsSession(fileName, parseCodexRecords(text))
}

export function buildCodexRecordsSession(fileName: string, records: unknown[]): Session {
  const session = buildCodexSession(records, baseName(fileName))
  const origin = codexOriginFromPath(fileName)
  if (origin) session.origin = origin
  const deltas = buildCodexDeltas(session, records)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}

function buildClaudeFileSession(fileName: string, text: string): Session {
  return buildClaudeRecordsSession(fileName, parseClaudeRecords(text))
}

export function buildClaudeRecordsSession(fileName: string, records: unknown[]): Session {
  const session = buildClaudeSession(records, baseName(fileName))
  const deltas = buildClaudeDeltas(session, records)
  if (deltas.length > 0) session.fsDeltas = deltas
  return session
}

export function buildCodexSessions(
  rootFileName: string,
  rootRecords: unknown[],
  children: Array<{ fileName: string; records: unknown[] }>,
): Session {
  const root = buildCodexRecordsSession(rootFileName, rootRecords)
  if (children.length === 0) return mergeCodexSessions(root, [])
  const childSessions = children.map((child) =>
    buildCodexRecordsSession(child.fileName, child.records),
  )
  return mergeCodexSessions(root, childSessions)
}

function buildCodexSessionFromText(
  fileName: string,
  text: string,
  children: PreparedTextFile[],
): Session {
  const root = buildCodexFileSession(fileName, text)
  if (children.length === 0) return mergeCodexSessions(root, [])

  const childSessions = children.flatMap((child) => {
    try {
      return [buildCodexFileSession(child.fileName, child.text)]
    } catch {
      return []
    }
  })
  return mergeCodexSessions(root, childSessions)
}

type TextRequest = Extract<PrepareRequest, { kind: 'text' }>

function buildTextSession(request: TextRequest): Session {
  if (request.source === 'codex') {
    return buildCodexSessionFromText(request.fileName, request.text, request.children ?? [])
  }
  if (request.source === 'claude') {
    return buildClaudeFileSession(request.fileName, request.text)
  }
  return parseSessionText(request.text, baseName(request.fileName))
}

function buildSession(request: PrepareRequest): Session {
  switch (request.kind) {
    case 'text':
      return buildTextSession(request)
    case 'opencode': {
      const session = parseOpencodeSession(request.raw)
      if (request.deltas.length > 0) session.fsDeltas = request.deltas
      if (request.reconstruction) session.reconstruction = request.reconstruction
      return session
    }
    case 'session':
      return request.session
  }
}

/**
 * Единственная точка подготовки: разбор источника, построение сессии и replay.
 * Используется и в worker, и как синхронный fallback.
 */
export function prepareSession(request: PrepareRequest): PreparedSession {
  const session = buildSession(request)
  return { session, replay: buildReplay(session) }
}
