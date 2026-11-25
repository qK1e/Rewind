use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSessionSummary {
    id: String,
    path: String,
    title: String,
    directory: String,
    created_at: i64,
    updated_at: i64,
}

const MAX_SCAN_LINES: usize = 2_000;
const MAX_SCAN_BYTES: u64 = 4 * 1024 * 1024;
const TITLE_LIMIT: usize = 80;

fn sessions_root() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("REVIEWVIEWER_CODEX_HOME") {
        let path = PathBuf::from(custom);
        return path.exists().then_some(path);
    }

    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()?;
    Some(PathBuf::from(home).join(".codex").join("sessions"))
}

fn is_rollout(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with("rollout-") && name.ends_with(".jsonl"))
        .unwrap_or(false)
}

fn collect_rollouts(root: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            collect_rollouts(&path, out);
        } else if file_type.is_file() && is_rollout(&path) {
            out.push(path);
        }
    }
}

fn mtime_ms(path: &Path) -> i64 {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let shifted_month = (month + 9) % 12;
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

fn parse_rfc3339_ms(text: &str) -> Option<i64> {
    let (date, rest) = text.split_once('T')?;
    let mut date_parts = date.split('-');
    let year: i64 = date_parts.next()?.parse().ok()?;
    let month: i64 = date_parts.next()?.parse().ok()?;
    let day: i64 = date_parts.next()?.parse().ok()?;

    let (clock, offset_seconds) = match rest.strip_suffix('Z') {
        Some(clock) => (clock, 0),
        None => {
            let sign_index = rest.rfind(['+', '-'])?;
            let (clock, offset) = rest.split_at(sign_index);
            let sign = if offset.starts_with('-') { -1 } else { 1 };
            let mut parts = offset[1..].split(':');
            let hours: i64 = parts.next()?.parse().ok()?;
            let minutes: i64 = parts.next().unwrap_or("0").parse().ok()?;
            (clock, sign * (hours * 3600 + minutes * 60))
        }
    };

    let (whole_seconds, fraction) = clock.split_once('.').unwrap_or((clock, "0"));
    let mut clock_parts = whole_seconds.split(':');
    let hours: i64 = clock_parts.next()?.parse().ok()?;
    let minutes: i64 = clock_parts.next()?.parse().ok()?;
    let seconds: i64 = clock_parts.next()?.parse().ok()?;

    let millis = fraction
        .chars()
        .take(3)
        .collect::<String>()
        .trim_end()
        .parse::<i64>()
        .unwrap_or(0)
        * if fraction.len() >= 3 { 1 } else { 10_i64.pow(3 - fraction.len() as u32) };

    let days = days_from_civil(year, month, day);
    let epoch_seconds =
        days * 86_400 + hours * 3_600 + minutes * 60 + seconds - offset_seconds;
    Some(epoch_seconds * 1_000 + millis)
}

fn is_service_message(text: &str) -> bool {
    let trimmed = text.trim_start();
    [
        "<permissions instructions",
        "# AGENTS.md instructions",
        "<environment_context",
        "<user_instructions",
    ]
    .iter()
    .any(|prefix| trimmed.starts_with(prefix))
}

fn message_text(payload: &Value) -> Option<String> {
    if payload.get("type").and_then(Value::as_str) != Some("message") {
        return None;
    }
    if payload.get("role").and_then(Value::as_str) != Some("user") {
        return None;
    }

    let mut parts = Vec::new();
    for block in payload.get("content").and_then(Value::as_array)? {
        if block.get("type").and_then(Value::as_str) != Some("input_text") {
            continue;
        }
        if let Some(text) = block.get("text").and_then(Value::as_str) {
            if !text.trim().is_empty() {
                parts.push(text);
            }
        }
    }

    let text = parts.join("\n");
    let text = text.trim();
    if text.is_empty() || is_service_message(text) {
        return None;
    }
    Some(text.to_string())
}

fn session_title(text: &str) -> String {
    let first_line = text.lines().next().unwrap_or("").trim();
    let title: String = first_line.chars().take(TITLE_LIMIT).collect();
    if title.is_empty() {
        "Codex session".to_string()
    } else {
        title
    }
}

fn fallback_id(path: &Path) -> String {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("codex-session")
        .to_string()
}

fn read_summary(path: &Path) -> Option<CodexSessionSummary> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);

    let mut id: Option<String> = None;
    let mut directory = String::new();
    let mut title: Option<String> = None;
    let mut created_at: Option<i64> = None;
    let mut scanned_bytes = 0_u64;

    for (index, line) in reader.lines().enumerate() {
        let Ok(line) = line else {
            break;
        };
        scanned_bytes += line.len() as u64 + 1;

        if let Ok(value) = serde_json::from_str::<Value>(&line) {
            match value.get("type").and_then(Value::as_str) {
                Some("session_meta") => {
                    if let Some(payload) = value.get("payload") {
                        if id.is_none() {
                            id = payload
                                .get("id")
                                .or_else(|| payload.get("session_id"))
                                .and_then(Value::as_str)
                                .map(str::to_string);
                        }
                        if directory.is_empty() {
                            directory = payload
                                .get("cwd")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string();
                        }
                        if created_at.is_none() {
                            created_at = payload
                                .get("timestamp")
                                .and_then(Value::as_str)
                                .and_then(parse_rfc3339_ms);
                        }
                    }
                }
                Some("response_item") => {
                    if title.is_none() {
                        if let Some(payload) = value.get("payload") {
                            title = message_text(payload).map(|text| session_title(&text));
                        }
                    }
                }
                _ => {}
            }
        }

        let complete =
            id.is_some() && title.is_some() && !directory.is_empty() && created_at.is_some();
        if complete || index + 1 >= MAX_SCAN_LINES || scanned_bytes >= MAX_SCAN_BYTES {
            break;
        }
    }

    let updated_at = mtime_ms(path);
    Some(CodexSessionSummary {
        id: id.unwrap_or_else(|| fallback_id(path)),
        path: path.to_string_lossy().to_string(),
        title: title.unwrap_or_else(|| "Codex session".to_string()),
        directory,
        created_at: created_at.unwrap_or(updated_at),
        updated_at,
    })
}

fn list_sessions_in(root: &Path) -> Vec<CodexSessionSummary> {
    if !root.exists() {
        return Vec::new();
    }

    let mut files = Vec::new();
    collect_rollouts(root, &mut files);

    let mut sessions: Vec<CodexSessionSummary> =
        files.iter().filter_map(|path| read_summary(path)).collect();
    sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    sessions
}

#[tauri::command]
pub fn codex_list_sessions() -> Result<Vec<CodexSessionSummary>, String> {
    let Some(root) = sessions_root() else {
        return Ok(Vec::new());
    };
    Ok(list_sessions_in(&root))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_fixture(dir: &Path, name: &str, lines: &[&str]) -> PathBuf {
        let path = dir.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, lines.join("\n")).unwrap();
        path
    }

    fn fixture_home(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "reviewviewer-codex-test-{}-{tag}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_rfc3339_timestamps() {
        assert_eq!(parse_rfc3339_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            parse_rfc3339_ms("2026-07-08T09:16:25.944Z"),
            Some(1_783_502_185_944)
        );
        assert_eq!(parse_rfc3339_ms("not a timestamp"), None);
    }

    #[test]
    fn lists_rollout_sessions() {
        let home = fixture_home("list");

        write_fixture(
            &home,
            "2026/07/08/rollout-2026-07-08T09-16-25-019f4103.jsonl",
            &[
                r#"{"timestamp":"2026-07-08T09:16:32.535Z","type":"session_meta","payload":{"session_id":"019f4103","id":"019f4103","timestamp":"2026-07-08T09:16:25.944Z","cwd":"C:\\work\\demo"}}"#,
                r#"{"timestamp":"2026-07-08T09:16:32.547Z","type":"response_item","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"<permissions instructions>"}]}}"#,
                r##"{"timestamp":"2026-07-08T09:16:32.548Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions for C:\\work\\demo"}]}}"##,
                r#"{"timestamp":"2026-07-08T09:16:32.561Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Fix the login bug\nsecond line"}]}}"#,
            ],
        );

        write_fixture(
            &home,
            "2026/07/09/rollout-2026-07-09T10-00-00-empty.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"empty-session"}}"#],
        );

        write_fixture(&home, "2026/07/09/notes.txt", &["ignored"]);

        let sessions = list_sessions_in(&home);
        assert_eq!(sessions.len(), 2);

        let named = sessions
            .iter()
            .find(|session| session.id == "019f4103")
            .unwrap();
        assert_eq!(named.title, "Fix the login bug");
        assert_eq!(named.directory, "C:\\work\\demo");
        assert_eq!(named.created_at, 1_783_502_185_944);
        assert!(named.path.ends_with(".jsonl"));

        let empty = sessions
            .iter()
            .find(|session| session.id == "empty-session")
            .unwrap();
        assert_eq!(empty.title, "Codex session");
        assert_eq!(empty.directory, "");

        let payload = serde_json::to_value(&sessions).unwrap();
        assert!(payload[0].get("createdAt").is_some());
        assert!(payload[0].get("updatedAt").is_some());
        assert!(payload[0].get("created_at").is_none());

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn missing_root_returns_empty_list() {
        let home = fixture_home("missing");

        let sessions = list_sessions_in(&home.join("absent"));
        assert!(sessions.is_empty());

        let _ = std::fs::remove_dir_all(&home);
    }
}
