use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::time::{Duration, UNIX_EPOCH};

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    id: String,
    title: String,
    directory: String,
    created_at: i64,
    updated_at: i64,
}

#[derive(Serialize)]
struct SessionDetail {
    id: String,
    project_id: String,
    title: String,
    directory: String,
    time_created: i64,
    time_updated: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    time_busy: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens_input: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens_output: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens_reasoning: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens_cache_read: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tokens_cache_write: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cost: Option<f64>,
}

#[derive(Serialize)]
struct MessageRow {
    id: String,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    message_type: Option<String>,
    time_created: i64,
    data: Value,
}

#[derive(Serialize)]
struct PartRow {
    id: String,
    message_id: String,
    time_created: i64,
    data: Value,
}

#[derive(Serialize)]
struct LocationSwitch {
    time: i64,
    from: String,
    to: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawSession {
    schema: String,
    session: SessionDetail,
    messages: Vec<MessageRow>,
    parts: Vec<PartRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    locations: Vec<LocationSwitch>,
}

/// Версия текстового файла источника: размер и время изменения.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileVersion {
    size: u64,
    mtime_ms: f64,
}

/// Завершённый кусок текста от байтового offset. Неполная строка остаётся в файле.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TailChunk {
    text: String,
    offset: u64,
    eof: bool,
}

/// Отпечаток сессии opencode для дешёвого обнаружения изменений.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpencodeSessionVersion {
    schema: String,
    time_updated: i64,
    message_count: i64,
    part_count: i64,
    total_length: i64,
    max_updated: i64,
}

/// Курсор, с которого клиент просит изменения. Совпадает с `OpencodeSessionVersion`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionCursor {
    #[serde(default)]
    schema: String,
    #[serde(default)]
    time_updated: i64,
    #[serde(default)]
    message_count: i64,
    #[serde(default)]
    part_count: i64,
    #[serde(default)]
    max_updated: i64,
}

/// Изменённые строки сессии opencode либо полная сессия при перечитывании.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDelta {
    schema: String,
    full: bool,
    session: SessionDetail,
    messages: Vec<MessageRow>,
    parts: Vec<PartRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    locations: Vec<LocationSwitch>,
}

const LEGACY_LIST_SQL: &str = "select id, title, directory, time_created, time_updated \
     from session order by time_updated desc";

const V2_ONLY_LIST_SQL: &str = "select id, coalesce(title, ''), directory, time_created, time_updated \
     from session_v2 where time_archived is null \
     order by 5 desc";

const V2_LIST_SQL: &str = "select id, coalesce(title, ''), directory, time_created, time_updated \
     from session_v2 where time_archived is null \
     union all \
     select s.id, coalesce(s.title, ''), s.directory, s.time_created, s.time_updated \
     from session s \
     where not exists (select 1 from session_v2 v where v.id = s.id) \
     order by 5 desc";

fn database_path() -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("REWIND_OPENCODE_DB") {
        let path = PathBuf::from(custom);
        if path.exists() {
            return Ok(path);
        }
        return Err(format!(
            "opencode database not found at {}",
            path.display()
        ));
    }

    let home =
        std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| {
            "cannot resolve home directory; set REWIND_OPENCODE_DB".to_string()
        })?;

    let path = PathBuf::from(home)
        .join(".local")
        .join("share")
        .join("opencode")
        .join("opencode.db");

    if !path.exists() {
        return Err(format!(
            "opencode database not found at {}",
            path.display()
        ));
    }

    Ok(path)
}

fn connect() -> Result<Connection, String> {
    let path = database_path()?;
    let connection = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("failed to open {}: {error}", path.display()))?;
    // Сессия может писаться прямо сейчас: ждём освобождения блокировки вместо
    // мгновенной ошибки. Read-only режим не даёт нам испортить базу.
    connection
        .busy_timeout(Duration::from_millis(5_000))
        .map_err(|error| format!("failed to set busy_timeout: {error}"))?;
    Ok(connection)
}

fn parse_json(text: String) -> Value {
    serde_json::from_str(&text).unwrap_or(Value::String(text))
}

fn db_error(error: rusqlite::Error) -> String {
    error.to_string()
}

fn has_v2_schema(connection: &Connection) -> Result<bool, String> {
    let count: i64 = connection
        .query_row(
            "select count(*) from sqlite_master \
             where type = 'table' \
             and name in ('session_v2', 'session_message', 'session_part')",
            [],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    Ok(count == 3)
}

fn table_exists(connection: &Connection, name: &str) -> Result<bool, String> {
    let count: i64 = connection
        .query_row(
            "select count(*) from sqlite_master where type = 'table' and name = ?1",
            [name],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    Ok(count > 0)
}

fn query_sessions(connection: &Connection, sql: &str) -> Result<Vec<SessionSummary>, String> {
    let mut statement = connection.prepare(sql).map_err(db_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok(SessionSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                directory: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })
        .map_err(db_error)?;

    let mut sessions = Vec::new();
    for row in rows {
        sessions.push(row.map_err(db_error)?);
    }
    Ok(sessions)
}

fn load_session_detail(
    connection: &Connection,
    session_id: &str,
    table: &str,
) -> Result<Option<SessionDetail>, String> {
    let sql = format!(
        "select id, project_id, coalesce(title, ''), directory, time_created, time_updated \
         from {table} where id = ?1"
    );
    connection
        .query_row(&sql, [session_id], |row| {
            Ok(SessionDetail {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                directory: row.get(3)?,
                time_created: row.get(4)?,
                time_updated: row.get(5)?,
                time_busy: None,
                tokens_input: None,
                tokens_output: None,
                tokens_reasoning: None,
                tokens_cache_read: None,
                tokens_cache_write: None,
                cost: None,
            })
        })
        .optional()
        .map_err(db_error)
}

/// Колонки расхода v2, добавленные в схему позже: старые базы их не имеют.
const USAGE_COLUMNS: [&str; 7] = [
    "time_busy",
    "tokens_input",
    "tokens_output",
    "tokens_reasoning",
    "tokens_cache_read",
    "tokens_cache_write",
    "cost",
];

fn session_v2_columns(connection: &Connection) -> Result<HashSet<String>, String> {
    let mut statement = connection
        .prepare("pragma table_info(session_v2)")
        .map_err(db_error)?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(db_error)?;
    let mut columns = HashSet::new();
    for row in rows {
        columns.insert(row.map_err(db_error)?);
    }
    Ok(columns)
}

/// Деталь v2 вместе с итоговым расходом и активным временем из `session_v2`.
/// Колонки расхода появились в схеме позже, поэтому отсутствующие подменяются
/// `null`: старая база загружается без расхода, а не падает.
fn load_v2_session_detail(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<SessionDetail>, String> {
    let columns = session_v2_columns(connection)?;
    let mut select = String::from(
        "id, project_id, coalesce(title, ''), directory, time_created, time_updated",
    );
    for name in USAGE_COLUMNS {
        select.push_str(", ");
        select.push_str(if columns.contains(name) { name } else { "null" });
    }
    let sql = format!("select {select} from session_v2 where id = ?1");

    connection
        .query_row(&sql, [session_id], |row| {
            Ok(SessionDetail {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                directory: row.get(3)?,
                time_created: row.get(4)?,
                time_updated: row.get(5)?,
                time_busy: row.get(6)?,
                tokens_input: row.get(7)?,
                tokens_output: row.get(8)?,
                tokens_reasoning: row.get(9)?,
                tokens_cache_read: row.get(10)?,
                tokens_cache_write: row.get(11)?,
                cost: row.get(12)?,
            })
        })
        .optional()
        .map_err(db_error)
}

fn load_legacy_session(
    connection: &Connection,
    session_id: &str,
) -> Result<RawSession, String> {
    if !table_exists(connection, "session")? {
        return Err(format!("session {session_id} not found"));
    }
    let session = load_session_detail(connection, session_id, "session")?
        .ok_or_else(|| format!("session {session_id} not found"))?;

    let messages = if table_exists(connection, "message")? {
        let mut statement = connection
            .prepare(
                "select id, time_created, data from message \
                 where session_id = ?1 order by time_created asc, id asc",
            )
            .map_err(db_error)?;

        let rows = statement
            .query_map([session_id], |row| {
                let data: String = row.get(2)?;
                Ok(MessageRow {
                    id: row.get(0)?,
                    message_type: None,
                    time_created: row.get(1)?,
                    data: parse_json(data),
                })
            })
            .map_err(db_error)?;

        let mut messages = Vec::new();
        for row in rows {
            messages.push(row.map_err(db_error)?);
        }
        messages
    } else {
        Vec::new()
    };

    let parts = if table_exists(connection, "part")? {
        let mut statement = connection
            .prepare(
                "select id, message_id, time_created, data from part \
                 where session_id = ?1 order by time_created asc, id asc",
            )
            .map_err(db_error)?;

        let rows = statement
            .query_map([session_id], |row| {
                let data: String = row.get(3)?;
                Ok(PartRow {
                    id: row.get(0)?,
                    message_id: row.get(1)?,
                    time_created: row.get(2)?,
                    data: parse_json(data),
                })
            })
            .map_err(db_error)?;

        let mut parts = Vec::new();
        for row in rows {
            parts.push(row.map_err(db_error)?);
        }
        parts
    } else {
        Vec::new()
    };

    Ok(RawSession {
        schema: "v1".to_string(),
        session,
        messages,
        parts,
        locations: Vec::new(),
    })
}

fn nested_directory(value: &Value, keys: &[&str]) -> Option<String> {
    let mut current = value;
    for key in keys {
        current = current.get(*key)?;
    }
    let directory = current.as_str()?.trim();
    if directory.is_empty() {
        None
    } else {
        Some(directory.to_string())
    }
}

fn location_switch(time_created: i64, data: &Value) -> Option<LocationSwitch> {
    let from = nested_directory(data, &["previous", "location", "directory"])?;
    let to = nested_directory(data, &["location", "directory"])?;
    let time = data
        .get("time")
        .and_then(Value::as_i64)
        .unwrap_or(time_created);
    Some(LocationSwitch { time, from, to })
}

fn load_locations(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<LocationSwitch>, String> {
    let mut statement = connection
        .prepare(
            "select time_created, data from session_message \
             where session_id = ?1 and type = 'location-switched' \
             order by time_created asc, seq asc",
        )
        .map_err(db_error)?;

    let rows = statement
        .query_map([session_id], |row| {
            let time_created: i64 = row.get(0)?;
            let data: String = row.get(1)?;
            Ok((time_created, parse_json(data)))
        })
        .map_err(db_error)?;

    let mut locations = Vec::new();
    for row in rows {
        let (time_created, data) = row.map_err(db_error)?;
        if let Some(switch) = location_switch(time_created, &data) {
            locations.push(switch);
        }
    }
    Ok(locations)
}

fn load_v2_session(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<RawSession>, String> {
    let Some(session) = load_v2_session_detail(connection, session_id)? else {
        return Ok(None);
    };

    let messages = {
        let mut statement = connection
            .prepare(
                "select id, type, time_created, data from session_message \
                 where session_id = ?1 and type in ('user', 'assistant') \
                 order by time_created asc, seq asc",
            )
            .map_err(db_error)?;

        let rows = statement
            .query_map([session_id], |row| {
                let data: String = row.get(3)?;
                Ok(MessageRow {
                    id: row.get(0)?,
                    message_type: Some(row.get(1)?),
                    time_created: row.get(2)?,
                    data: parse_json(data),
                })
            })
            .map_err(db_error)?;

        let mut messages = Vec::new();
        for row in rows {
            messages.push(row.map_err(db_error)?);
        }
        messages
    };

    let parts = {
        let mut statement = connection
            .prepare(
                "select message_id, ordinal, time_created, data from session_part \
                 where session_id = ?1 order by time_created asc, ordinal asc",
            )
            .map_err(db_error)?;

        let rows = statement
            .query_map([session_id], |row| {
                let message_id: String = row.get(0)?;
                let ordinal: i64 = row.get(1)?;
                let data: String = row.get(3)?;
                let data = parse_json(data);
                let id = data
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("{message_id}:{ordinal}"));

                Ok(PartRow {
                    id,
                    message_id,
                    time_created: row.get(2)?,
                    data,
                })
            })
            .map_err(db_error)?;

        let mut parts = Vec::new();
        for row in rows {
            parts.push(row.map_err(db_error)?);
        }
        parts
    };

    Ok(Some(RawSession {
        schema: "v2".to_string(),
        session,
        messages,
        parts,
        locations: load_locations(connection, session_id)?,
    }))
}

#[tauri::command]
pub fn opencode_list_sessions() -> Result<Vec<SessionSummary>, String> {
    let connection = connect()?;
    if has_v2_schema(&connection)? {
        let sql = if table_exists(&connection, "session")? {
            V2_LIST_SQL
        } else {
            V2_ONLY_LIST_SQL
        };
        query_sessions(&connection, sql)
    } else {
        query_sessions(&connection, LEGACY_LIST_SQL)
    }
}

#[tauri::command]
pub fn opencode_load_session(session_id: String) -> Result<RawSession, String> {
    let connection = connect()?;

    if has_v2_schema(&connection)? {
        if let Some(raw) = load_v2_session(&connection, &session_id)? {
            return Ok(raw);
        }
    }

    load_legacy_session(&connection, &session_id)
}

#[tauri::command]
pub fn load_text_session(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|error| format!("failed to read {path}: {error}"))
}

fn file_version(path: &str) -> Result<FileVersion, String> {
    let metadata = std::fs::metadata(path)
        .map_err(|error| format!("source-unavailable: failed to stat {path}: {error}"))?;
    if !metadata.is_file() {
        return Err(format!("source-unavailable: {path} is not a file"));
    }
    let mtime_ms = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as f64)
        .unwrap_or(0.0);
    Ok(FileVersion {
        size: metadata.len(),
        mtime_ms,
    })
}

/// Дешёвая проверка версии текстового источника без чтения содержимого.
#[tauri::command]
pub fn session_live_probe(path: String) -> Result<FileVersion, String> {
    file_version(&path)
}

/// Читает от `offset` до EOF, но возвращает только завершённые строки.
/// Последняя неполная строка остаётся в файле и не сдвигает offset.
#[tauri::command]
pub fn session_live_read_tail(path: String, offset: u64) -> Result<TailChunk, String> {
    let mut file = File::open(&path)
        .map_err(|error| format!("source-unavailable: failed to open {path}: {error}"))?;
    let size = file
        .metadata()
        .map_err(|error| format!("source-unavailable: failed to stat {path}: {error}"))?
        .len();
    if offset > size {
        return Err(format!(
            "source-rewritten: {path} shrank from {offset} to {size} bytes"
        ));
    }

    file.seek(SeekFrom::Start(offset))
        .map_err(|error| format!("read-failed: failed to seek {path}: {error}"))?;
    let mut buffer = Vec::new();
    file.read_to_end(&mut buffer)
        .map_err(|error| format!("read-failed: failed to read {path}: {error}"))?;

    let complete_len = match buffer.iter().rposition(|byte| *byte == b'\n') {
        Some(index) => index + 1,
        None => 0,
    };
    let text = String::from_utf8(buffer[..complete_len].to_vec())
        .map_err(|error| format!("parse-failed: {path} contains invalid UTF-8: {error}"))?;

    Ok(TailChunk {
        text,
        offset: offset + complete_len as u64,
        eof: true,
    })
}

fn legacy_session_version(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<OpencodeSessionVersion>, String> {
    let Some(detail) = load_session_detail(connection, session_id, "session")? else {
        return Ok(None);
    };

    let (message_count, message_length, message_updated): (i64, i64, i64) = connection
        .query_row(
            "select count(*), coalesce(sum(length(data)), 0), coalesce(max(time_created), 0) \
             from message where session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_error)?;
    let (part_count, part_length, part_updated): (i64, i64, i64) = connection
        .query_row(
            "select count(*), coalesce(sum(length(data)), 0), coalesce(max(time_created), 0) \
             from part where session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_error)?;

    Ok(Some(OpencodeSessionVersion {
        schema: "v1".to_string(),
        time_updated: detail.time_updated,
        message_count,
        part_count,
        total_length: message_length + part_length,
        max_updated: detail.time_updated.max(message_updated).max(part_updated),
    }))
}

fn v2_session_version(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<OpencodeSessionVersion>, String> {
    let Some(detail) = load_session_detail(connection, session_id, "session_v2")? else {
        return Ok(None);
    };

    let (message_count, message_length, message_updated): (i64, i64, i64) = connection
        .query_row(
            "select count(*), coalesce(sum(length(data)), 0), coalesce(max(time_updated), 0) \
             from session_message where session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_error)?;
    let (part_count, part_length, part_updated): (i64, i64, i64) = connection
        .query_row(
            "select count(*), coalesce(sum(length(data)), 0), coalesce(max(time_updated), 0) \
             from session_part where session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_error)?;

    Ok(Some(OpencodeSessionVersion {
        schema: "v2".to_string(),
        time_updated: detail.time_updated,
        message_count,
        part_count,
        total_length: message_length + part_length,
        max_updated: detail
            .time_updated
            .max(message_updated)
            .max(part_updated),
    }))
}

#[tauri::command]
pub fn opencode_session_version(session_id: String) -> Result<OpencodeSessionVersion, String> {
    let connection = connect()?;
    if has_v2_schema(&connection)? {
        if let Some(version) = v2_session_version(&connection, &session_id)? {
            return Ok(version);
        }
    }
    legacy_session_version(&connection, &session_id)?
        .ok_or_else(|| format!("source-unavailable: session {session_id} not found"))
}

fn raw_to_delta(raw: RawSession, full: bool) -> SessionDelta {
    SessionDelta {
        schema: raw.schema,
        full,
        session: raw.session,
        messages: raw.messages,
        parts: raw.parts,
        locations: raw.locations,
    }
}

fn load_v2_message_rows(
    connection: &Connection,
    session_id: &str,
    cursor: i64,
) -> Result<Vec<MessageRow>, String> {
    let mut statement = connection
        .prepare(
            "select id, type, time_created, data from session_message \
             where session_id = ?1 and type in ('user', 'assistant') and time_updated > ?2 \
             order by time_created asc, seq asc",
        )
        .map_err(db_error)?;

    let rows = statement
        .query_map(rusqlite::params![session_id, cursor], |row| {
            let data: String = row.get(3)?;
            Ok(MessageRow {
                id: row.get(0)?,
                message_type: Some(row.get(1)?),
                time_created: row.get(2)?,
                data: parse_json(data),
            })
        })
        .map_err(db_error)?;

    let mut messages = Vec::new();
    for row in rows {
        messages.push(row.map_err(db_error)?);
    }
    Ok(messages)
}

fn load_v2_part_rows(
    connection: &Connection,
    session_id: &str,
    cursor: i64,
) -> Result<Vec<PartRow>, String> {
    let mut statement = connection
        .prepare(
            "select message_id, ordinal, time_created, data from session_part \
             where session_id = ?1 and time_updated > ?2 \
             order by time_created asc, ordinal asc",
        )
        .map_err(db_error)?;

    let rows = statement
        .query_map(rusqlite::params![session_id, cursor], |row| {
            let message_id: String = row.get(0)?;
            let ordinal: i64 = row.get(1)?;
            let data: String = row.get(3)?;
            let data = parse_json(data);
            let id = data
                .get("id")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("{message_id}:{ordinal}"));

            Ok(PartRow {
                id,
                message_id,
                time_created: row.get(2)?,
                data,
            })
        })
        .map_err(db_error)?;

    let mut parts = Vec::new();
    for row in rows {
        parts.push(row.map_err(db_error)?);
    }
    Ok(parts)
}

/// Изменённые строки v2 или полная сессия. Для v1 всегда полное перечитывание.
#[tauri::command]
pub fn opencode_load_session_since(
    session_id: String,
    since: VersionCursor,
) -> Result<SessionDelta, String> {
    let connection = connect()?;

    if has_v2_schema(&connection)? {
        if let Some(version) = v2_session_version(&connection, &session_id)? {
            let requires_full = since.schema != "v2"
                || since.message_count > version.message_count
                || since.part_count > version.part_count
                || since.max_updated > version.max_updated
                || since.time_updated > version.time_updated;

            if requires_full {
                if let Some(raw) = load_v2_session(&connection, &session_id)? {
                    return Ok(raw_to_delta(raw, true));
                }
            } else {
                let session = load_v2_session_detail(&connection, &session_id)?
                    .ok_or_else(|| format!("source-unavailable: session {session_id} not found"))?;
                let cursor = since.time_updated.max(since.max_updated);
                let messages = load_v2_message_rows(&connection, &session_id, cursor)?;
                let parts = load_v2_part_rows(&connection, &session_id, cursor)?;
                return Ok(SessionDelta {
                    schema: "v2".to_string(),
                    full: false,
                    session,
                    messages,
                    parts,
                    locations: load_locations(&connection, &session_id)?,
                });
            }
        }
    }

    let raw = load_legacy_session(&connection, &session_id)?;
    Ok(raw_to_delta(raw, true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvGuard;

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            std::env::remove_var("REWIND_OPENCODE_DB");
        }
    }

    const LEGACY_TABLES: &str = "create table session (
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
        );";

    fn fixture_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "rewind-opencode-test-{}-{name}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_fixture() -> PathBuf {
        let dir = fixture_dir("legacy");
        let db = dir.join("opencode.db");

        let connection = Connection::open(&db).unwrap();
        connection.execute_batch(LEGACY_TABLES).unwrap();

        connection
            .execute(
                "insert into session values (?1, ?2, ?3, ?4, ?5, ?6)",
                rusqlite::params!["s1", "project-1", "Demo", "C:/work", 1, 10],
            )
            .unwrap();
        connection
            .execute(
                "insert into message values (?1, ?2, ?3, ?4)",
                rusqlite::params!["m1", "s1", 1, r#"{"role":"user"}"#],
            )
            .unwrap();
        connection
            .execute(
                "insert into message values (?1, ?2, ?3, ?4)",
                rusqlite::params!["m2", "s1", 2, r#"{"role":"assistant"}"#],
            )
            .unwrap();
        connection
            .execute(
                "insert into part values (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params!["p1", "s1", "m1", 1, r#"{"type":"text","text":"hi"}"#],
            )
            .unwrap();
        connection
            .execute(
                "insert into part values (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![
                    "p2",
                    "s1",
                    "m2",
                    2,
                    r#"{"type":"tool","tool":"write","callID":"c1","state":{"status":"completed","input":{"filePath":"a.ts","content":"x"},"output":"ok","time":{"start":2,"end":4}}}"#
                ],
            )
            .unwrap();

        db
    }

    fn write_v2_fixture(name: &str) -> PathBuf {
        let dir = fixture_dir(name);
        let db = dir.join("opencode.db");
        let connection = Connection::open(&db).unwrap();

        connection.execute_batch(LEGACY_TABLES).unwrap();
        connection
            .execute_batch(
                "create table session_v2 (
                    id text primary key,
                    project_id text not null,
                    title text,
                    directory text not null,
                    time_created integer not null,
                    time_updated integer not null,
                    time_archived integer,
                    time_busy integer,
                    tokens_input integer default 0 not null,
                    tokens_output integer default 0 not null,
                    tokens_reasoning integer default 0 not null,
                    tokens_cache_read integer default 0 not null,
                    tokens_cache_write integer default 0 not null,
                    cost real default 0 not null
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
                );",
            )
            .unwrap();

        connection
            .execute_batch(
                "insert into session_v2 (id, project_id, title, directory, time_created, time_updated, time_archived) values
                    ('s-new', 'project-v2', 'New session', 'C:/work', 1, 30, null),
                    ('s-archived', 'project-v2', 'Archived', 'C:/work', 1, 25, 5),
                    ('s-old', 'project-v2', 'Old session', 'C:/work', 1, 20, null);
                update session_v2 set time_busy = 5, tokens_input = 100, tokens_output = 20,
                    tokens_reasoning = 3, tokens_cache_read = 40, tokens_cache_write = 2,
                    cost = 0.5 where id = 's-new';
                insert into session values
                    ('s-old', 'project-v2', 'Old legacy copy', 'C:/work', 1, 20),
                    ('s-legacy', 'project-legacy', 'Legacy only', 'C:/work', 1, 10);
                insert into session_message values
                    ('m-user', 's-new', 'user', 0, 2, 2, '{\"text\":\"hello\",\"time\":{\"created\":2}}'),
                    ('m-loc', 's-new', 'location-switched', 2, 200, 200, '{\"previous\":{\"location\":{\"directory\":\"C:/work\"}},\"location\":{\"directory\":\"C:/work/wt/fix-app\"}}'),
                    ('m-asst', 's-new', 'assistant', 1, 3, 5, '{\"content\":[],\"snapshot\":{\"start\":\"tree-a\",\"end\":\"tree-b\",\"files\":[\"src/a.ts\"]}}'),
                    ('m-loc-back', 's-new', 'location-switched', 3, 300, 300, '{\"time\":320,\"previous\":{\"location\":{\"directory\":\"C:/work/wt/fix-app\"}},\"location\":{\"directory\":\"C:/work\"}}'),
                    ('m-old-user', 's-old', 'user', 0, 2, 2, '{\"text\":\"old hello\",\"time\":{\"created\":2}}'),
                    ('m-old-asst', 's-old', 'assistant', 1, 3, 4, '{\"content\":[{\"type\":\"text\",\"text\":\"inline answer\"}],\"snapshot\":{\"start\":\"tree-old-a\",\"end\":\"tree-old-b\",\"files\":[\"src/old.ts\"]}}'),
                    ('m-legacy', 's-legacy', 'user', 0, 7, 7, '{\"role\":\"user\"}');
                insert into session_part values
                    ('m-asst', 's-new', 0, 'text', null, 4, 4, '{\"type\":\"text\",\"text\":\"hi\"}'),
                    ('m-asst', 's-new', 1, 'tool', 'call-1', 5, 5, '{\"type\":\"tool\",\"id\":\"call-1\",\"name\":\"write\",\"state\":{\"status\":\"completed\",\"input\":{\"path\":\"src/a.ts\",\"content\":\"x\"},\"content\":[{\"type\":\"text\",\"text\":\"ok\"}]},\"time\":{\"created\":5,\"completed\":6}}');
                insert into message values ('m-legacy', 's-legacy', 7, '{\"role\":\"user\"}');
                insert into part values ('p-legacy', 's-legacy', 'm-legacy', 7, '{\"type\":\"text\",\"text\":\"legacy\"}');",
            )
            .unwrap();

        db
    }

    /// База со свежей схемой opencode: только v2-таблицы, устаревшей `session` нет.
    fn write_v2_only_fixture(name: &str) -> PathBuf {
        let dir = fixture_dir(name);
        let db = dir.join("opencode.db");
        let connection = Connection::open(&db).unwrap();

        connection
            .execute_batch(
                "create table session_v2 (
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
                );",
            )
            .unwrap();

        connection
            .execute_batch(
                "insert into session_v2 values
                    ('s-new', 'project-v2', 'New session', 'C:/work', 1, 30, null),
                    ('s-archived', 'project-v2', 'Archived', 'C:/work', 1, 25, 5),
                    ('s-old', 'project-v2', 'Old session', 'C:/work', 1, 20, null);
                insert into session_message values
                    ('m-user', 's-new', 'user', 0, 2, 2, '{\"text\":\"hello\",\"time\":{\"created\":2}}');",
            )
            .unwrap();

        db
    }

    fn use_database(db: &PathBuf) -> EnvGuard {
        std::env::set_var("REWIND_OPENCODE_DB", db);
        EnvGuard
    }

    #[test]
    fn reads_opencode_database() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_fixture();
        let _env = use_database(&db);

        let sessions = opencode_list_sessions().unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "s1");
        assert_eq!(sessions[0].title, "Demo");
        assert_eq!(sessions[0].directory, "C:/work");

        let raw = opencode_load_session("s1".to_string()).unwrap();
        assert_eq!(raw.schema, "v1");
        assert_eq!(raw.session.directory, "C:/work");
        assert_eq!(raw.session.project_id, "project-1");
        assert_eq!(raw.messages.len(), 2);
        assert_eq!(raw.parts.len(), 2);
        assert_eq!(raw.parts[1].data["tool"], "write");
        assert_eq!(raw.parts[1].data["state"]["input"]["content"], "x");

        let payload = serde_json::to_value(&raw).unwrap();
        assert_eq!(payload["schema"], "v1");
        assert_eq!(payload["session"]["project_id"], "project-1");
        assert!(payload["session"].get("time_created").is_some());
        assert!(payload["messages"][0].get("time_created").is_some());
        assert!(payload["messages"][0].get("type").is_none());
        assert!(payload.get("locations").is_none());
        assert!(payload["parts"][0].get("message_id").is_some());
        assert!(payload["parts"][0].get("time_created").is_some());
        assert!(payload["parts"][0].get("messageId").is_none());

        let summaries = serde_json::to_value(&sessions).unwrap();
        assert!(summaries[0].get("createdAt").is_some());
        assert!(summaries[0].get("updatedAt").is_some());
        assert!(summaries[0].get("created_at").is_none());

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn lists_v2_sessions_without_archived_or_duplicates() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_fixture("v2-list");
        let _env = use_database(&db);

        let sessions = opencode_list_sessions().unwrap();
        let ids: Vec<&str> = sessions.iter().map(|session| session.id.as_str()).collect();
        assert_eq!(ids, vec!["s-new", "s-old", "s-legacy"]);
        assert_eq!(
            sessions
                .iter()
                .filter(|session| session.id == "s-old")
                .count(),
            1
        );
        assert!(sessions.iter().all(|session| session.id != "s-archived"));

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn lists_v2_sessions_when_legacy_table_is_absent() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_only_fixture("v2-only-list");
        let _env = use_database(&db);

        let sessions = opencode_list_sessions().unwrap();
        let ids: Vec<&str> = sessions.iter().map(|session| session.id.as_str()).collect();
        assert_eq!(ids, vec!["s-new", "s-old"]);
        assert!(sessions.iter().all(|session| session.id != "s-archived"));

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn loads_v2_session_when_legacy_table_is_absent() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_only_fixture("v2-only-load");
        let _env = use_database(&db);

        let raw = opencode_load_session("s-new".to_string()).unwrap();
        assert_eq!(raw.schema, "v2");
        assert_eq!(raw.session.project_id, "project-v2");
        assert_eq!(raw.messages.len(), 1);
        // Схема без колонок расхода загружается без них, а не падает.
        assert!(raw.session.tokens_input.is_none());
        assert!(raw.session.cost.is_none());

        let error = match opencode_load_session("missing".to_string()) {
            Ok(_) => panic!("expected missing session to fail"),
            Err(error) => error,
        };
        assert!(error.contains("not found"), "{error}");
        assert!(!error.contains("no such table"), "{error}");

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn loads_v2_session_and_falls_back_to_legacy() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_fixture("v2-load");
        let _env = use_database(&db);

        let raw = opencode_load_session("s-new".to_string()).unwrap();
        assert_eq!(raw.schema, "v2");
        assert_eq!(raw.session.project_id, "project-v2");
        assert_eq!(raw.messages.len(), 2);
        assert_eq!(raw.messages[1].message_type.as_deref(), Some("assistant"));
        assert_eq!(raw.parts.len(), 2);
        assert_eq!(raw.parts[0].id, "m-asst:0");
        assert_eq!(raw.parts[1].id, "call-1");
        assert_eq!(raw.parts[1].data["name"], "write");

        assert_eq!(raw.locations.len(), 2);
        assert_eq!(raw.locations[0].time, 200);
        assert_eq!(raw.locations[0].from, "C:/work");
        assert_eq!(raw.locations[0].to, "C:/work/wt/fix-app");
        assert_eq!(raw.locations[1].time, 320);
        assert_eq!(raw.locations[1].from, "C:/work/wt/fix-app");
        assert_eq!(raw.locations[1].to, "C:/work");
        assert!(raw
            .messages
            .iter()
            .all(|message| message.message_type.as_deref() != Some("location-switched")));

        assert_eq!(raw.session.time_busy, Some(5));
        assert_eq!(raw.session.tokens_input, Some(100));
        assert_eq!(raw.session.tokens_output, Some(20));
        assert_eq!(raw.session.tokens_reasoning, Some(3));
        assert_eq!(raw.session.tokens_cache_read, Some(40));
        assert_eq!(raw.session.tokens_cache_write, Some(2));
        assert_eq!(raw.session.cost, Some(0.5));

        let payload = serde_json::to_value(&raw).unwrap();
        assert_eq!(payload["schema"], "v2");
        assert_eq!(payload["messages"][1]["type"], "assistant");
        assert_eq!(payload["parts"][0]["id"], "m-asst:0");
        assert_eq!(payload["locations"][0]["from"], "C:/work");
        assert_eq!(payload["locations"][1]["to"], "C:/work");
        assert_eq!(payload["locations"][1]["time"], 320);
        assert_eq!(payload["session"]["tokens_input"], 100);
        assert_eq!(payload["session"]["cost"], 0.5);

        let old = opencode_load_session("s-old".to_string()).unwrap();
        assert_eq!(old.schema, "v2");
        assert!(old.parts.is_empty());
        assert_eq!(
            old.messages[1].data["content"][0]["text"],
            "inline answer"
        );

        let legacy = opencode_load_session("s-legacy".to_string()).unwrap();
        assert_eq!(legacy.schema, "v1");
        assert_eq!(legacy.session.title, "Legacy only");
        assert_eq!(legacy.messages.len(), 1);
        assert_eq!(legacy.parts.len(), 1);

        let legacy_payload = serde_json::to_value(&legacy).unwrap();
        assert_eq!(legacy_payload["schema"], "v1");
        assert!(legacy_payload["messages"][0].get("type").is_none());
        assert!(legacy.session.tokens_input.is_none());
        assert!(legacy_payload["session"].get("tokens_input").is_none());

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    fn live_file(name: &str) -> PathBuf {
        let dir = fixture_dir(name);
        dir.join("session.jsonl")
    }

    #[test]
    fn probes_text_file_size_and_mtime() {
        let path = live_file("probe");
        std::fs::write(&path, "one\n").unwrap();

        let first = session_live_probe(path.display().to_string()).unwrap();
        assert_eq!(first.size, 4);
        assert!(first.mtime_ms > 0.0);

        std::fs::write(&path, "one\ntwo\n").unwrap();
        let second = session_live_probe(path.display().to_string()).unwrap();
        assert_eq!(second.size, 8);

        std::fs::remove_file(&path).unwrap();
        let error = session_live_probe(path.display().to_string()).unwrap_err();
        assert!(error.starts_with("source-unavailable:"), "{error}");

        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn reads_only_complete_lines_and_keeps_partial_tail() {
        let path = live_file("tail");
        std::fs::write(&path, "one\npartial").unwrap();

        let first = session_live_read_tail(path.display().to_string(), 0).unwrap();
        assert_eq!(first.text, "one\n");
        assert_eq!(first.offset, 4);
        assert!(first.eof);

        std::fs::write(&path, "one\npartial\nrest").unwrap();
        let second = session_live_read_tail(path.display().to_string(), 4).unwrap();
        assert_eq!(second.text, "partial\n");
        assert_eq!(second.offset, 12);

        let empty = session_live_read_tail(path.display().to_string(), 12).unwrap();
        assert_eq!(empty.text, "");
        assert_eq!(empty.offset, 12);

        std::fs::write(&path, "héllo\n").unwrap();
        let multibyte = session_live_read_tail(path.display().to_string(), 0).unwrap();
        assert_eq!(multibyte.text, "héllo\n");
        assert_eq!(multibyte.offset, 7);

        std::fs::write(&path, "abc").unwrap();
        let error = session_live_read_tail(path.display().to_string(), 10).unwrap_err();
        assert!(error.starts_with("source-rewritten:"), "{error}");

        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    fn version_of(session_id: &str) -> OpencodeSessionVersion {
        opencode_session_version(session_id.to_string()).unwrap()
    }

    fn cursor_from(version: &OpencodeSessionVersion) -> VersionCursor {
        VersionCursor {
            schema: version.schema.clone(),
            time_updated: version.time_updated,
            message_count: version.message_count,
            part_count: version.part_count,
            max_updated: version.max_updated,
        }
    }

    #[test]
    fn reports_v2_and_v1_versions() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_fixture("live-version");
        let _env = use_database(&db);

        let v2 = version_of("s-new");
        assert_eq!(v2.schema, "v2");
        assert_eq!(v2.time_updated, 30);
        assert_eq!(v2.message_count, 4);
        assert_eq!(v2.part_count, 2);
        assert!(v2.total_length > 0);
        assert_eq!(v2.max_updated, 300);

        let v1 = version_of("s-legacy");
        assert_eq!(v1.schema, "v1");
        assert_eq!(v1.message_count, 1);
        assert_eq!(v1.part_count, 1);

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn loads_changed_v2_rows_and_falls_back_to_full_legacy() {
        let _lock = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let db = write_v2_fixture("live-since");
        let _env = use_database(&db);

        let initial = version_of("s-new");
        let unchanged = opencode_load_session_since("s-new".to_string(), cursor_from(&initial))
            .unwrap();
        assert!(!unchanged.full);
        assert!(unchanged.messages.is_empty());
        assert!(unchanged.parts.is_empty());

        let connection = Connection::open(&db).unwrap();
        connection
            .execute(
                "insert into session_message values (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                rusqlite::params![
                    "m-added",
                    "s-new",
                    "assistant",
                    4,
                    9,
                    400,
                    r#"{"content":[{"type":"text","text":"added"}],"snapshot":{"start":"tree-b","end":"tree-c","files":["src/b.ts"]}}"#
                ],
            )
            .unwrap();
        connection
            .execute(
                "insert into session_part values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                rusqlite::params![
                    "m-added",
                    "s-new",
                    0,
                    "text",
                    None::<String>,
                    9,
                    401,
                    r#"{"type":"text","text":"added"}"#
                ],
            )
            .unwrap();

        let added = opencode_load_session_since("s-new".to_string(), cursor_from(&initial)).unwrap();
        assert!(!added.full);
        assert_eq!(added.messages.len(), 1);
        assert_eq!(added.messages[0].id, "m-added");
        assert_eq!(added.parts.len(), 1);
        assert_eq!(added.parts[0].id, "m-added:0");

        let before_edit = version_of("s-new");
        connection
            .execute(
                "update session_part set data = ?1, time_updated = ?2 \
                 where message_id = 'm-asst' and ordinal = 0",
                rusqlite::params![
                    r#"{"type":"text","text":"edited"}"#,
                    500
                ],
            )
            .unwrap();
        let edited =
            opencode_load_session_since("s-new".to_string(), cursor_from(&before_edit)).unwrap();
        assert!(!edited.full);
        assert!(edited.messages.is_empty());
        assert_eq!(edited.parts.len(), 1);
        assert_eq!(edited.parts[0].data["text"], "edited");

        let before_delete = version_of("s-new");
        connection
            .execute("delete from session_message where id = 'm-added'", [])
            .unwrap();
        connection
            .execute(
                "delete from session_part where message_id = 'm-added'",
                [],
            )
            .unwrap();
        let deleted =
            opencode_load_session_since("s-new".to_string(), cursor_from(&before_delete)).unwrap();
        assert!(deleted.full);
        assert_eq!(deleted.messages.len(), 2);

        let legacy = opencode_load_session_since("s-legacy".to_string(), cursor_from(&initial))
            .unwrap();
        assert!(legacy.full);
        assert_eq!(legacy.schema, "v1");
        assert_eq!(legacy.messages.len(), 1);

        drop(connection);
        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }
}
