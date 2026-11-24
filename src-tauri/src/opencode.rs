use std::path::PathBuf;

use rusqlite::{Connection, OpenFlags};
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
#[serde(rename_all = "camelCase")]
pub struct RawSession {
    session: SessionDetail,
    messages: Vec<MessageRow>,
    parts: Vec<PartRow>,
}

fn database_path() -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("REVIEWVIEWER_OPENCODE_DB") {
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
            "cannot resolve home directory; set REVIEWVIEWER_OPENCODE_DB".to_string()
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

#[tauri::command]
pub fn opencode_list_sessions() -> Result<Vec<SessionSummary>, String> {
    let connection = connect()?;
    let mut statement = connection
        .prepare(
            "select id, title, directory, time_created, time_updated \
             from session order by time_updated desc",
        )
        .map_err(db_error)?;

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

#[tauri::command]
pub fn opencode_load_session(session_id: String) -> Result<RawSession, String> {
    let connection = connect()?;

    let session = connection
        .query_row(
            "select id, project_id, title, directory, time_created, time_updated \
             from session where id = ?1",
            [&session_id],
            |row| {
                Ok(SessionDetail {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    title: row.get(2)?,
                    directory: row.get(3)?,
                    time_created: row.get(4)?,
                    time_updated: row.get(5)?,
                })
            },
        )
        .map_err(|error| format!("session {session_id} not found: {error}"))?;

    let messages = {
        let mut statement = connection
            .prepare(
                "select id, time_created, data from message \
                 where session_id = ?1 order by time_created asc, id asc",
            )
            .map_err(db_error)?;

        let rows = statement
            .query_map([&session_id], |row| {
                let data: String = row.get(2)?;
                Ok(MessageRow {
                    id: row.get(0)?,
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
            .query_map([&session_id], |row| {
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
        session,
        messages,
        parts,
    })
}

#[tauri::command]
pub fn load_text_session(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|error| format!("failed to read {path}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_fixture() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "reviewviewer-opencode-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("opencode.db");

        let connection = Connection::open(&db).unwrap();
        connection
            .execute_batch(
                "create table session (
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
                );",
            )
            .unwrap();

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

    #[test]
    fn reads_opencode_database() {
        let db = write_fixture();
        std::env::set_var("REVIEWVIEWER_OPENCODE_DB", &db);

        let sessions = opencode_list_sessions().unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "s1");
        assert_eq!(sessions[0].title, "Demo");
        assert_eq!(sessions[0].directory, "C:/work");

        let raw = opencode_load_session("s1".to_string()).unwrap();
        assert_eq!(raw.session.directory, "C:/work");
        assert_eq!(raw.session.project_id, "project-1");
        assert_eq!(raw.messages.len(), 2);
        assert_eq!(raw.parts.len(), 2);
        assert_eq!(raw.parts[1].data["tool"], "write");
        assert_eq!(raw.parts[1].data["state"]["input"]["content"], "x");

        let payload = serde_json::to_value(&raw).unwrap();
        assert_eq!(payload["session"]["project_id"], "project-1");
        assert!(payload["session"].get("time_created").is_some());
        assert!(payload["messages"][0].get("time_created").is_some());
        assert!(payload["parts"][0].get("message_id").is_some());
        assert!(payload["parts"][0].get("time_created").is_some());
        assert!(payload["parts"][0].get("messageId").is_none());

        let summaries = serde_json::to_value(&sessions).unwrap();
        assert!(summaries[0].get("createdAt").is_some());
        assert!(summaries[0].get("updatedAt").is_some());
        assert!(summaries[0].get("created_at").is_none());

        std::env::remove_var("REVIEWVIEWER_OPENCODE_DB");
        let _ = std::fs::remove_dir_all(db.parent().unwrap());
    }
}
