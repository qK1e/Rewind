use std::path::PathBuf;

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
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

const LEGACY_LIST_SQL: &str = "select id, title, directory, time_created, time_updated \
     from session order by time_updated desc";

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
    Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("failed to open {}: {error}", path.display()))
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
            })
        })
        .optional()
        .map_err(db_error)
}

fn load_legacy_session(
    connection: &Connection,
    session_id: &str,
) -> Result<RawSession, String> {
    let session = load_session_detail(connection, session_id, "session")?
        .ok_or_else(|| format!("session {session_id} not found"))?;

    let messages = {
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
    };

    let parts = {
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
    let Some(session) = load_session_detail(connection, session_id, "session_v2")? else {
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
        query_sessions(&connection, V2_LIST_SQL)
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

        let payload = serde_json::to_value(&raw).unwrap();
        assert_eq!(payload["schema"], "v2");
        assert_eq!(payload["messages"][1]["type"], "assistant");
        assert_eq!(payload["parts"][0]["id"], "m-asst:0");
        assert_eq!(payload["locations"][0]["from"], "C:/work");
        assert_eq!(payload["locations"][1]["to"], "C:/work");
        assert_eq!(payload["locations"][1]["time"], 320);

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

        drop(_env);
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }
}
