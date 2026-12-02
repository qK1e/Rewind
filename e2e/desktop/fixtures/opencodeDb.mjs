import { DatabaseSync } from 'node:sqlite'

const LEGACY_SCHEMA = `
  create table session (
    id text primary key,
    project_id text not null,
    title text not null,
    directory text not null,
    time_created integer not null,
    time_updated integer not null
  );
  create table message (
    id text primary key,
    session_id text not null,
    time_created integer not null,
    data text not null
  );
  create table part (
    id text primary key,
    session_id text not null,
    message_id text not null,
    time_created integer not null,
    data text not null
  );
`

const V2_SCHEMA = `
  create table session_v2 (
    id text primary key,
    project_id text not null,
    title text,
    directory text not null,
    time_created integer not null,
    time_updated integer not null,
    time_archived integer
  );
  create table session_message (
    id text primary key,
    session_id text not null,
    type text not null,
    seq integer not null,
    time_created integer not null,
    time_updated integer not null,
    data text not null
  );
  create table session_part (
    message_id text not null,
    session_id text not null,
    ordinal integer not null,
    type text not null,
    call_id text,
    time_created integer not null,
    time_updated integer not null,
    data text not null,
    primary key(message_id, ordinal)
  );
`

/** Пустая схема opencode: приложение стартует без сессий, но без ошибки. */
export function createEmptyOpencodeDb(dbPath) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(LEGACY_SCHEMA)
    db.exec(V2_SCHEMA)
  } finally {
    db.close()
  }
}

function insertLegacySession(db, session) {
  db.prepare(
    'insert into session (id, project_id, title, directory, time_created, time_updated) values (?, ?, ?, ?, ?, ?)',
  ).run(
    session.id,
    session.projectId,
    session.title,
    session.directory,
    session.timeCreated,
    session.timeUpdated,
  )

  const insertMessage = db.prepare(
    'insert into message (id, session_id, time_created, data) values (?, ?, ?, ?)',
  )
  for (const message of session.messages ?? []) {
    insertMessage.run(
      message.id,
      session.id,
      message.timeCreated,
      JSON.stringify(message.data),
    )
  }

  const insertPart = db.prepare(
    'insert into part (id, session_id, message_id, time_created, data) values (?, ?, ?, ?, ?)',
  )
  for (const part of session.parts ?? []) {
    insertPart.run(
      part.id,
      session.id,
      part.messageId,
      part.timeCreated,
      JSON.stringify(part.data),
    )
  }
}

function insertV2Session(db, session) {
  db.prepare(
    'insert into session_v2 (id, project_id, title, directory, time_created, time_updated, time_archived) values (?, ?, ?, ?, ?, ?, null)',
  ).run(
    session.id,
    session.projectId,
    session.title,
    session.directory,
    session.timeCreated,
    session.timeUpdated,
  )

  const insertMessage = db.prepare(
    'insert into session_message (id, session_id, type, seq, time_created, time_updated, data) values (?, ?, ?, ?, ?, ?, ?)',
  )
  for (const message of session.messages ?? []) {
    insertMessage.run(
      message.id,
      session.id,
      message.type,
      message.seq,
      message.timeCreated,
      message.timeUpdated,
      JSON.stringify(message.data),
    )
  }

  const insertPart = db.prepare(
    'insert into session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) values (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  for (const part of session.parts ?? []) {
    insertPart.run(
      part.messageId,
      session.id,
      part.ordinal,
      part.type,
      part.callId ?? null,
      part.timeCreated,
      part.timeUpdated,
      JSON.stringify(part.data),
    )
  }
}

/**
 * Создаёт `opencode.db` со схемами v1 и v2 и набором сессий.
 * Сессии v2 дополнительно содержат `location-switched` сообщения.
 */
export function writeOpencodeFixture({ dbPath, sessions }) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(LEGACY_SCHEMA)
    db.exec(V2_SCHEMA)
    db.exec('begin')
    for (const session of sessions) {
      if (session.schema === 'v2') insertV2Session(db, session)
      else insertLegacySession(db, session)
    }
    db.exec('commit')
  } finally {
    db.close()
  }
}

/**
 * Дописывает новое сообщение в живую v2-сессию и двигает `time_updated` —
 * ровно то, что делает настоящий opencode во время работы агента.
 */
export function appendOpencodeUserMessage(dbPath, { sessionId, id, text, timeCreated }) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('pragma busy_timeout = 5000')
    db.exec('begin immediate')
    db.prepare(
      `insert into session_message (id, session_id, type, seq, time_created, time_updated, data)
       values (?, ?, 'user', ?, ?, ?, ?)`,
    ).run(
      id,
      sessionId,
      timeCreated,
      timeCreated,
      timeCreated,
      JSON.stringify({ text, time: { created: timeCreated } }),
    )
    db.prepare('update session_v2 set time_updated = max(time_updated, ?) where id = ?').run(
      timeCreated,
      sessionId,
    )
    db.exec('commit')
  } finally {
    db.close()
  }
}

/** Текущий `time_updated` v2-сессии — база для следующего live-шага. */
export function readOpencodeSessionUpdated(dbPath, sessionId) {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = db
      .prepare('select time_updated from session_v2 where id = ?')
      .get(sessionId)
    return row?.time_updated ?? 0
  } finally {
    db.close()
  }
}
