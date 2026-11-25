import type { Session, SessionAgent, SessionEvent } from '../model'

export function namespaceCodexSession(session: Session, agent: SessionAgent): Session {
  const prefix = agent.threadId
  const idMap = new Map<string, string>()
  const events: SessionEvent[] = session.events.map((event) => {
    const id = `${prefix}:${event.id}`
    idMap.set(event.id, id)
    if (event.kind === 'tool') {
      return {
        ...event,
        id,
        callId: `${prefix}:${event.callId}`,
        agent,
      }
    }
    return { ...event, id, agent }
  })
  const fsDeltas = (session.fsDeltas ?? []).map((delta) => ({
    ...delta,
    eventId: idMap.get(delta.eventId) ?? `${prefix}:${delta.eventId}`,
  }))

  return {
    ...session,
    events,
    fsDeltas: fsDeltas.length > 0 ? fsDeltas : undefined,
  }
}

export function mergeCodexSessions(root: Session, children: Session[]): Session {
  const base = root.agent ? namespaceCodexSession(root, root.agent) : root
  if (children.length === 0) return base

  const sessions = [
    base,
    ...children.map((child) =>
      namespaceCodexSession(
        child,
        child.agent ?? { threadId: child.threadId ?? child.id },
      ),
    ),
  ]
  const ordered = sessions.flatMap((session, order) =>
    session.events.map((event) => ({ event, order })),
  )
  ordered.sort((left, right) => left.event.ts - right.event.ts || left.order - right.order)

  const deltas = sessions.flatMap((session) => session.fsDeltas ?? [])

  return {
    ...root,
    events: ordered.map((entry) => entry.event),
    fsDeltas: deltas.length > 0 ? deltas : undefined,
  }
}
