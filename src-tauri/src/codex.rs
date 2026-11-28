use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionOrigin {
    platform: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    distro: Option<String>,
}

impl SessionOrigin {
    fn windows() -> Self {
        Self {
            platform: "windows".to_string(),
            distro: None,
        }
    }

    fn wsl(distro: &str) -> Self {
        Self {
            platform: "wsl".to_string(),
            distro: Some(distro.to_string()),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionAgent {
    thread_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_thread_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    depth: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    nickname: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    role: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSessionSummary {
    id: String,
    path: String,
    title: String,
    directory: String,
    created_at: i64,
    updated_at: i64,
    origin: SessionOrigin,
    #[serde(skip_serializing_if = "Option::is_none")]
    thread_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    agent: Option<SessionAgent>,
}

#[derive(Clone)]
struct CodexRoot {
    home: PathBuf,
    sessions: PathBuf,
    origin: SessionOrigin,
    unc_root: Option<String>,
}

const MAX_SCAN_LINES: usize = 2_000;
const MAX_SCAN_BYTES: u64 = 128 * 1024;
const TITLE_LIMIT: usize = 500;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn user_home() -> Option<PathBuf> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .ok()
        .map(PathBuf::from)
}

fn wsl_unc_root(distro: &str) -> String {
    let local = format!("\\\\wsl.localhost\\{distro}");
    if Path::new(&local).exists() {
        local
    } else {
        format!("\\\\wsl$\\{distro}")
    }
}

fn origin_for_path(path: &Path) -> SessionOrigin {
    let normalized = path.to_string_lossy().replace('/', "\\");
    let lower = normalized.to_ascii_lowercase();
    for prefix in ["\\\\wsl.localhost\\", "\\\\wsl$\\"] {
        if lower.starts_with(prefix) {
            let distro = normalized[prefix.len()..].split('\\').next().unwrap_or("");
            if !distro.is_empty() {
                return SessionOrigin::wsl(distro);
            }
            return SessionOrigin::wsl("wsl");
        }
    }
    SessionOrigin::windows()
}

fn agent_from_value(value: &Value, thread_id: &str) -> Option<SessionAgent> {
    let spawn = value.get("subagent")?.get("thread_spawn")?;
    Some(SessionAgent {
        thread_id: thread_id.to_string(),
        parent_thread_id: spawn
            .get("parent_thread_id")
            .and_then(Value::as_str)
            .map(str::to_string),
        depth: spawn.get("depth").and_then(Value::as_i64),
        path: spawn
            .get("agent_path")
            .and_then(Value::as_str)
            .map(str::to_string),
        nickname: spawn
            .get("agent_nickname")
            .and_then(Value::as_str)
            .map(str::to_string),
        role: spawn
            .get("agent_role")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn agent_from_source(raw: Option<&str>, thread_id: &str) -> Option<SessionAgent> {
    let value: Value = serde_json::from_str(raw?).ok()?;
    agent_from_value(&value, thread_id)
}

fn agent_from_columns(
    thread_id: &str,
    nickname: Option<String>,
    role: Option<String>,
    path: Option<String>,
) -> Option<SessionAgent> {
    if nickname.is_none() && role.is_none() && path.is_none() {
        return None;
    }
    Some(SessionAgent {
        thread_id: thread_id.to_string(),
        parent_thread_id: None,
        depth: None,
        path,
        nickname,
        role,
    })
}

fn build_root(path: PathBuf, origin: SessionOrigin) -> CodexRoot {
    let is_sessions = path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.eq_ignore_ascii_case("sessions"))
        .unwrap_or(false);

    let unc_root = origin.distro.as_deref().map(|distro| {
        let text = path.to_string_lossy().to_ascii_lowercase();
        if text.starts_with("\\\\wsl.localhost\\") {
            format!("\\\\wsl.localhost\\{distro}")
        } else if text.starts_with("\\\\wsl$\\") {
            format!("\\\\wsl$\\{distro}")
        } else {
            wsl_unc_root(distro)
        }
    });

    let (home, sessions) = if is_sessions {
        let home = path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| path.clone());
        (home, path)
    } else {
        (path.clone(), path.join("sessions"))
    };

    CodexRoot {
        home,
        sessions,
        origin,
        unc_root,
    }
}

fn roots_from_env(roots_var: Option<&str>, home_var: Option<&str>) -> Option<Vec<CodexRoot>> {
    if let Some(list) = roots_var {
        let roots = list
            .split(';')
            .map(str::trim)
            .filter(|entry| !entry.is_empty())
            .map(|entry| {
                let path = PathBuf::from(entry);
                let origin = origin_for_path(&path);
                build_root(path, origin)
            })
            .collect();
        return Some(roots);
    }

    if let Some(home) = home_var {
        let path = PathBuf::from(home);
        if !path.exists() {
            return Some(Vec::new());
        }
        let origin = origin_for_path(&path);
        return Some(vec![build_root(path, origin)]);
    }

    None
}

fn env_roots() -> Option<Vec<CodexRoot>> {
    let roots = std::env::var("REWIND_CODEX_ROOTS").ok();
    let home = std::env::var("REWIND_CODEX_HOME").ok();
    roots_from_env(roots.as_deref(), home.as_deref())
}

#[cfg(windows)]
fn wsl_distros() -> Vec<String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    use winreg::RegKey;

    let mut names = Vec::new();
    let Ok(lxss) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(
        "Software\\Microsoft\\Windows\\CurrentVersion\\Lxss",
        KEY_READ,
    ) else {
        return names;
    };

    for key in lxss.enum_keys().flatten() {
        let Ok(subkey) = lxss.open_subkey_with_flags(&key, KEY_READ) else {
            continue;
        };
        let Ok(name) = subkey.get_value::<String, _>("DistributionName") else {
            continue;
        };
        let name = name.trim();
        if !name.is_empty() {
            names.push(name.to_string());
        }
    }

    names.sort();
    names.dedup();
    names
}

#[cfg(not(windows))]
fn wsl_distros() -> Vec<String> {
    Vec::new()
}

fn wsl_home_dirs(distro: &str) -> Vec<PathBuf> {
    for prefix in ["\\\\wsl.localhost", "\\\\wsl$"] {
        let home = PathBuf::from(format!("{prefix}\\{distro}\\home"));
        let Ok(entries) = std::fs::read_dir(&home) else {
            continue;
        };

        let mut dirs = Vec::new();
        for entry in entries.flatten() {
            if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                dirs.push(entry.path());
            }
        }

        let root = PathBuf::from(format!("{prefix}\\{distro}\\root"));
        if root.is_dir() {
            dirs.push(root);
        }

        dirs.sort();
        dirs.dedup();
        return dirs;
    }

    Vec::new()
}

fn discover_roots() -> Vec<CodexRoot> {
    if let Some(roots) = env_roots() {
        return roots;
    }

    let mut roots = Vec::new();
    if let Some(home) = user_home() {
        roots.push(build_root(home.join(".codex"), SessionOrigin::windows()));
    }

    for distro in wsl_distros() {
        for home in wsl_home_dirs(&distro) {
            roots.push(build_root(home.join(".codex"), SessionOrigin::wsl(&distro)));
        }
    }

    roots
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
        * if fraction.len() >= 3 {
            1
        } else {
            10_i64.pow(3 - fraction.len() as u32)
        };

    let days = days_from_civil(year, month, day);
    let epoch_seconds = days * 86_400 + hours * 3_600 + minutes * 60 + seconds - offset_seconds;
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
    if first_line.is_empty() {
        return "Codex session".to_string();
    }

    let mut title: String = first_line.chars().take(TITLE_LIMIT).collect();
    if first_line.chars().count() > TITLE_LIMIT {
        title.push('…');
    }
    title
}

/// Убирает служебный verbatim-префикс Windows и приводит пути диска к виду `C:/...`.
/// Исходный путь rollout-файла не меняется: он нужен для открытия сессии.
fn normalize_display_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let stripped = if let Some(rest) = trimmed.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = trimmed
        .strip_prefix(r"\\?\")
        .or_else(|| trimmed.strip_prefix(r"\\.\"))
    {
        rest.to_string()
    } else {
        trimmed.to_string()
    };

    let bytes = stripped.as_bytes();
    let is_drive_path = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/');
    if is_drive_path {
        stripped.replace('\\', "/")
    } else {
        stripped
    }
}

fn fallback_id(path: &Path) -> String {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("codex-session")
        .to_string()
}

fn read_summary(path: &Path, origin: &SessionOrigin) -> Option<CodexSessionSummary> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file.take(MAX_SCAN_BYTES));

    let mut id: Option<String> = None;
    let mut directory = String::new();
    let mut title: Option<String> = None;
    let mut created_at: Option<i64> = None;
    let mut thread_source: Option<String> = None;
    let mut agent: Option<SessionAgent> = None;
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
                            directory = normalize_display_path(
                                payload.get("cwd").and_then(Value::as_str).unwrap_or(""),
                            );
                        }
                        if created_at.is_none() {
                            created_at = payload
                                .get("timestamp")
                                .and_then(Value::as_str)
                                .and_then(parse_rfc3339_ms);
                        }
                        if thread_source.is_none() {
                            thread_source = payload
                                .get("thread_source")
                                .and_then(Value::as_str)
                                .map(str::to_string);
                        }
                        if agent.is_none() {
                            let thread_id = id.as_deref().unwrap_or("codex-session");
                            agent = payload
                                .get("source")
                                .and_then(|value| agent_from_value(value, thread_id));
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
        origin: origin.clone(),
        thread_source,
        agent,
    })
}

fn scan_files(files: &[PathBuf], origin: &SessionOrigin) -> Vec<CodexSessionSummary> {
    if files.is_empty() {
        return Vec::new();
    }

    let workers = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(4)
        .clamp(1, 8);
    let chunk_size = files.len().div_ceil(workers).max(1);

    std::thread::scope(|scope| {
        let handles: Vec<_> = files
            .chunks(chunk_size)
            .map(|chunk| {
                let origin = origin.clone();
                scope.spawn(move || {
                    chunk
                        .iter()
                        .filter_map(|path| read_summary(path, &origin))
                        .collect::<Vec<_>>()
                })
            })
            .collect();

        handles
            .into_iter()
            .flat_map(|handle| handle.join().unwrap_or_default())
            .collect()
    })
}

fn scan_root(root: &CodexRoot) -> Vec<CodexSessionSummary> {
    let mut files = Vec::new();
    collect_rollouts(&root.sessions, &mut files);
    scan_files(&files, &root.origin)
}

fn index_version(name: &str) -> Option<u64> {
    name.strip_prefix("state_")?
        .strip_suffix(".sqlite")?
        .parse()
        .ok()
}

fn find_index(home: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(home).ok()?;
    let mut best: Option<(u64, PathBuf)> = None;

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(version) = index_version(&name) else {
            continue;
        };
        if !entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false)
        {
            continue;
        }
        if best
            .as_ref()
            .map(|(best_version, _)| version > *best_version)
            .unwrap_or(true)
        {
            best = Some((version, entry.path()));
        }
    }

    best.map(|(_, path)| path)
}

struct TempIndex {
    dir: PathBuf,
    file: PathBuf,
}

impl TempIndex {
    fn copy(source: &Path) -> Result<Self, String> {
        let file_name = source
            .file_name()
            .ok_or_else(|| "index file name is missing".to_string())?;
        let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "rewind-codex-index-{}-{counter}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;

        let file = dir.join(file_name);
        std::fs::copy(source, &file).map_err(|error| error.to_string())?;

        for suffix in ["-wal", "-shm"] {
            let mut from = source.as_os_str().to_os_string();
            from.push(suffix);
            let from = PathBuf::from(from);
            if from.exists() {
                let mut to = file.as_os_str().to_os_string();
                to.push(suffix);
                let _ = std::fs::copy(&from, PathBuf::from(to));
            }
        }

        Ok(Self { dir, file })
    }
}

impl Drop for TempIndex {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn open_index_file(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("failed to open {}: {error}", path.display()))
}

fn table_columns(connection: &Connection, table: &str) -> Result<HashSet<String>, String> {
    let mut statement = connection
        .prepare(&format!("pragma table_info({table})"))
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;

    let mut columns = HashSet::new();
    for row in rows {
        columns.insert(row.map_err(|error| error.to_string())?);
    }
    Ok(columns)
}

fn optional_string(row: &rusqlite::Row<'_>, column: &str) -> Option<String> {
    row.get::<_, Option<String>>(column).ok().flatten()
}

fn optional_i64(row: &rusqlite::Row<'_>, column: &str) -> Option<i64> {
    row.get::<_, Option<i64>>(column).ok().flatten()
}

fn row_timestamp(row: &rusqlite::Row<'_>, millis: &str, seconds: &str) -> Option<i64> {
    optional_i64(row, millis)
        .or_else(|| optional_i64(row, seconds).map(|value| value.saturating_mul(1_000)))
}

fn index_title(title: Option<String>, first_user_message: Option<String>) -> String {
    if let Some(title) = title {
        let title = title.trim();
        if !title.is_empty() {
            return title.to_string();
        }
    }

    if let Some(message) = first_user_message {
        let message = message.trim();
        if !message.is_empty() {
            return session_title(message);
        }
    }

    "Codex session".to_string()
}

fn resolve_rollout_path(root: &CodexRoot, raw: &str) -> PathBuf {
    let raw = raw.trim();
    if let Some(unc_root) = &root.unc_root {
        if raw.starts_with('/') {
            let rest = raw.trim_start_matches('/').replace('/', "\\");
            return PathBuf::from(format!("{unc_root}\\{rest}"));
        }
    }
    PathBuf::from(raw)
}

fn read_index_file(
    path: &Path,
    root: &CodexRoot,
) -> Result<Option<Vec<CodexSessionSummary>>, String> {
    let connection = open_index_file(path)?;
    let columns = table_columns(&connection, "threads")?;
    if !columns.contains("rollout_path") {
        return Ok(None);
    }

    let mut selected = vec!["rollout_path"];
    for column in [
        "id",
        "cwd",
        "title",
        "first_user_message",
        "created_at_ms",
        "created_at",
        "updated_at_ms",
        "updated_at",
        "archived",
        "thread_source",
        "source",
        "agent_nickname",
        "agent_role",
        "agent_path",
    ] {
        if columns.contains(column) {
            selected.push(column);
        }
    }

    let sql = format!("select {} from threads", selected.join(", "));
    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    let mut rows = statement.query([]).map_err(|error| error.to_string())?;

    let mut candidates = Vec::new();
    while let Some(row) = rows.next().map_err(|error| error.to_string())? {
        if optional_i64(row, "archived").unwrap_or(0) != 0 {
            continue;
        }

        let Some(raw_path) = optional_string(row, "rollout_path") else {
            continue;
        };
        let path = resolve_rollout_path(root, &raw_path);
        let id = optional_string(row, "id").unwrap_or_else(|| fallback_id(&path));
        let thread_source = optional_string(row, "thread_source");
        let agent =
            agent_from_source(optional_string(row, "source").as_deref(), &id).or_else(|| {
                agent_from_columns(
                    &id,
                    optional_string(row, "agent_nickname"),
                    optional_string(row, "agent_role"),
                    optional_string(row, "agent_path"),
                )
            });

        candidates.push(IndexCandidate {
            id,
            path,
            title: index_title(
                optional_string(row, "title"),
                optional_string(row, "first_user_message"),
            ),
            directory: normalize_display_path(
                &optional_string(row, "cwd").unwrap_or_default(),
            ),
            created_at: row_timestamp(row, "created_at_ms", "created_at"),
            updated_at: row_timestamp(row, "updated_at_ms", "updated_at"),
            thread_source,
            agent,
        });
    }
    drop(rows);
    drop(statement);

    let sessions = retain_parallel(candidates, |candidate| candidate.path.exists())
        .into_iter()
        .map(|candidate| {
            let updated_at = candidate.updated_at.unwrap_or_else(|| mtime_ms(&candidate.path));
            CodexSessionSummary {
                id: candidate.id,
                path: candidate.path.to_string_lossy().to_string(),
                title: candidate.title,
                directory: candidate.directory,
                created_at: candidate.created_at.unwrap_or(updated_at),
                updated_at,
                origin: root.origin.clone(),
                thread_source: candidate.thread_source,
                agent: candidate.agent,
            }
        })
        .collect();

    Ok(Some(sessions))
}

struct IndexCandidate {
    id: String,
    path: PathBuf,
    title: String,
    directory: String,
    created_at: Option<i64>,
    updated_at: Option<i64>,
    thread_source: Option<String>,
    agent: Option<SessionAgent>,
}

/// Проверяет элементы параллельно: проверка существования rollout-файлов
/// по одному через UNC-пути WSL занимает основное время листинга.
fn retain_parallel<T, F>(items: Vec<T>, predicate: F) -> Vec<T>
where
    T: Send,
    F: Fn(&T) -> bool + Sync,
{
    if items.len() < 64 {
        return items.into_iter().filter(|item| predicate(item)).collect();
    }

    let workers = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(4)
        .clamp(1, 8)
        .min(items.len());
    if workers <= 1 {
        return items.into_iter().filter(|item| predicate(item)).collect();
    }

    let chunk_size = items.len().div_ceil(workers);
    let mut chunks: Vec<Vec<T>> = Vec::new();
    let mut current = Vec::with_capacity(chunk_size);
    for item in items {
        current.push(item);
        if current.len() == chunk_size {
            chunks.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        chunks.push(current);
    }

    std::thread::scope(|scope| {
        let handles: Vec<_> = chunks
            .into_iter()
            .map(|chunk| {
                let predicate = &predicate;
                scope.spawn(move || {
                    chunk
                        .into_iter()
                        .filter(|item| predicate(item))
                        .collect::<Vec<_>>()
                })
            })
            .collect();

        handles
            .into_iter()
            .flat_map(|handle| handle.join().unwrap_or_default())
            .collect()
    })
}

#[derive(Clone)]
struct IndexCacheEntry {
    mtime_ms: i64,
    size: u64,
    origin: SessionOrigin,
    unc_root: Option<String>,
    sessions: Vec<CodexSessionSummary>,
}

static INDEX_CACHE: OnceLock<Mutex<HashMap<PathBuf, IndexCacheEntry>>> = OnceLock::new();

fn index_cache() -> &'static Mutex<HashMap<PathBuf, IndexCacheEntry>> {
    INDEX_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn file_fingerprint(path: &Path) -> Option<(i64, u64)> {
    let metadata = std::fs::metadata(path).ok()?;
    let mtime = metadata
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis() as i64;
    Some((mtime, metadata.len()))
}

fn cached_index(
    path: &Path,
    mtime: i64,
    size: u64,
    root: &CodexRoot,
) -> Option<Vec<CodexSessionSummary>> {
    let cache = index_cache().lock().ok()?;
    let entry = cache.get(path)?;
    if entry.mtime_ms == mtime
        && entry.size == size
        && entry.origin == root.origin
        && entry.unc_root == root.unc_root
    {
        Some(entry.sessions.clone())
    } else {
        None
    }
}

fn store_index(
    path: &Path,
    mtime: i64,
    size: u64,
    root: &CodexRoot,
    sessions: &[CodexSessionSummary],
) {
    if let Ok(mut cache) = index_cache().lock() {
        cache.insert(
            path.to_path_buf(),
            IndexCacheEntry {
                mtime_ms: mtime,
                size,
                origin: root.origin.clone(),
                unc_root: root.unc_root.clone(),
                sessions: sessions.to_vec(),
            },
        );
    }
}

fn read_index(root: &CodexRoot) -> Option<Vec<CodexSessionSummary>> {
    let path = find_index(&root.home)?;
    let (mtime, size) = file_fingerprint(&path)?;
    if let Some(sessions) = cached_index(&path, mtime, size, root) {
        return Some(sessions);
    }

    let sessions = read_index_with_fallback(&path, root)?;
    store_index(&path, mtime, size, root, &sessions);
    Some(sessions)
}

fn read_index_with_fallback(path: &Path, root: &CodexRoot) -> Option<Vec<CodexSessionSummary>> {
    if let Ok(Some(sessions)) = read_index_file(path, root) {
        return Some(sessions);
    }

    let copy = TempIndex::copy(path).ok()?;
    read_index_file(&copy.file, root).ok().flatten()
}

fn normalize_rollout_path(path: &str) -> String {
    path.replace('/', "\\").to_ascii_lowercase()
}

fn dedupe_and_sort(sessions: &mut Vec<CodexSessionSummary>) {
    let mut seen = HashSet::new();
    sessions.retain(|session| seen.insert(normalize_rollout_path(&session.path)));
    sessions.sort_by(|left, right| {
        right
            .updated_at
            .cmp(&left.updated_at)
            .then_with(|| left.path.cmp(&right.path))
    });
}

fn root_sessions(root: CodexRoot) -> Vec<CodexSessionSummary> {
    match read_index(&root) {
        Some(sessions) => sessions,
        None => scan_root(&root),
    }
}

fn list_sessions_from_roots(roots: Vec<CodexRoot>) -> Vec<CodexSessionSummary> {
    let mut sessions = if roots.len() <= 1 {
        roots.into_iter().flat_map(root_sessions).collect()
    } else {
        std::thread::scope(|scope| {
            let handles: Vec<_> = roots
                .into_iter()
                .map(|root| scope.spawn(move || root_sessions(root)))
                .collect();

            handles
                .into_iter()
                .flat_map(|handle| handle.join().unwrap_or_default())
                .collect()
        })
    };
    dedupe_and_sort(&mut sessions);
    sessions
}

#[tauri::command]
pub async fn codex_list_sessions() -> Result<Vec<CodexSessionSummary>, String> {
    // Список строится на blocking-пуле: чтение индексов и UNC-путей WSL
    // не должно задерживать главный поток и отрисовку интерфейса.
    tauri::async_runtime::spawn_blocking(|| list_sessions_from_roots(discover_roots()))
        .await
        .map_err(|error| error.to_string())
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
            "rewind-codex-test-{}-{tag}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn windows_root(dir: &Path) -> CodexRoot {
        build_root(dir.to_path_buf(), SessionOrigin::windows())
    }

    fn create_index(dir: &Path, version: u64) -> Connection {
        std::fs::create_dir_all(dir).unwrap();
        let connection = Connection::open(dir.join(format!("state_{version}.sqlite"))).unwrap();
        connection
            .execute_batch(
                "create table threads (
                    id text primary key,
                    rollout_path text not null,
                    created_at integer,
                    updated_at integer,
                    cwd text,
                    title text,
                    first_user_message text,
                    archived integer default 0,
                    created_at_ms integer,
                    updated_at_ms integer,
                    thread_source text,
                    source text,
                    agent_nickname text,
                    agent_role text,
                    agent_path text
                );",
            )
            .unwrap();
        connection
    }

    fn insert_index_row(
        connection: &Connection,
        id: &str,
        rollout_path: &str,
        title: &str,
        first_user_message: &str,
        created_at: i64,
        updated_at: i64,
        archived: i64,
    ) {
        connection
            .execute(
                "insert into threads (
                    id, rollout_path, created_at, updated_at, cwd, title,
                    first_user_message, archived, created_at_ms, updated_at_ms
                ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                rusqlite::params![
                    id,
                    rollout_path,
                    created_at / 1000,
                    updated_at / 1000,
                    "C:\\work\\demo",
                    title,
                    first_user_message,
                    archived,
                    created_at,
                    updated_at
                ],
            )
            .unwrap();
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
            "sessions/2026/07/08/rollout-2026-07-08T09-16-25-019f4103.jsonl",
            &[
                r#"{"timestamp":"2026-07-08T09:16:32.535Z","type":"session_meta","payload":{"session_id":"019f4103","id":"019f4103","timestamp":"2026-07-08T09:16:25.944Z","cwd":"C:\\work\\demo"}}"#,
                r#"{"timestamp":"2026-07-08T09:16:32.547Z","type":"response_item","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"<permissions instructions>"}]}}"#,
                r##"{"timestamp":"2026-07-08T09:16:32.548Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions for C:\\work\\demo"}]}}"##,
                r#"{"timestamp":"2026-07-08T09:16:32.561Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Fix the login bug\nsecond line"}]}}"#,
            ],
        );

        write_fixture(
            &home,
            "sessions/2026/07/09/rollout-2026-07-09T10-00-00-empty.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"empty-session"}}"#],
        );

        write_fixture(&home, "sessions/2026/07/09/notes.txt", &["ignored"]);

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 2);

        let named = sessions
            .iter()
            .find(|session| session.id == "019f4103")
            .unwrap();
        assert_eq!(named.title, "Fix the login bug");
        assert_eq!(named.directory, "C:/work/demo");
        assert_eq!(named.created_at, 1_783_502_185_944);
        assert!(named.path.ends_with(".jsonl"));
        assert_eq!(named.origin, SessionOrigin::windows());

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
        assert_eq!(payload[0]["origin"]["platform"], "windows");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn lists_sessions_from_index() {
        let home = fixture_home("index");
        let rollout = write_fixture(&home, "sessions/2026/07/08/rollout-index.jsonl", &["{}"]);
        let archived = write_fixture(&home, "sessions/2026/07/08/rollout-archived.jsonl", &["{}"]);
        let untitled = write_fixture(&home, "sessions/2026/07/08/rollout-untitled.jsonl", &["{}"]);
        let missing = home.join("sessions").join("rollout-missing.jsonl");

        let connection = create_index(&home, 5);
        insert_index_row(
            &connection,
            "thread-1",
            &rollout.to_string_lossy(),
            "",
            "Indexed title\nmore text",
            1_700_000_000_000,
            1_700_000_100_000,
            0,
        );
        insert_index_row(
            &connection,
            "thread-2",
            &archived.to_string_lossy(),
            "Archived",
            "",
            1_700_000_000_000,
            1_700_000_200_000,
            1,
        );
        insert_index_row(
            &connection,
            "thread-3",
            &missing.to_string_lossy(),
            "Missing",
            "",
            1_700_000_000_000,
            1_700_000_300_000,
            0,
        );
        insert_index_row(
            &connection,
            "thread-4",
            &untitled.to_string_lossy(),
            "",
            "",
            1_700_000_000_000,
            1_700_000_400_000,
            0,
        );

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 2);
        let session = sessions
            .iter()
            .find(|session| session.id == "thread-1")
            .unwrap();
        assert_eq!(session.title, "Indexed title");
        assert_eq!(session.directory, "C:/work/demo");
        assert_eq!(session.created_at, 1_700_000_000_000);
        assert_eq!(session.updated_at, 1_700_000_100_000);

        let fallback = sessions
            .iter()
            .find(|session| session.id == "thread-4")
            .unwrap();
        assert_eq!(fallback.title, "Codex session");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn reads_subagent_metadata_from_index() {
        let home = fixture_home("subagent-index");
        let rollout = write_fixture(&home, "sessions/rollout-child.jsonl", &["{}"]);
        let connection = create_index(&home, 5);
        connection
            .execute(
                "insert into threads (
                    id, rollout_path, cwd, title, first_user_message, archived,
                    source, thread_source
                ) values (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)",
                rusqlite::params![
                    "child-thread",
                    rollout.to_string_lossy(),
                    "/home/user/project",
                    "Writer task",
                    "Write the code",
                    r#"{"subagent":{"thread_spawn":{"parent_thread_id":"root-thread","depth":1,"agent_path":"/root/writer","agent_nickname":"Mencius","agent_role":"code_writer"}}}"#,
                    "subagent",
                ],
            )
            .unwrap();

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        let session = sessions
            .iter()
            .find(|session| session.id == "child-thread")
            .unwrap();
        assert_eq!(session.thread_source.as_deref(), Some("subagent"));
        let agent = session.agent.as_ref().unwrap();
        assert_eq!(agent.thread_id, "child-thread");
        assert_eq!(agent.parent_thread_id.as_deref(), Some("root-thread"));
        assert_eq!(agent.path.as_deref(), Some("/root/writer"));
        assert_eq!(agent.nickname.as_deref(), Some("Mencius"));
        assert_eq!(agent.role.as_deref(), Some("code_writer"));

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn picks_latest_index_version_and_falls_back_to_seconds() {
        let home = fixture_home("index-version");
        let rollout = write_fixture(&home, "sessions/rollout-v5.jsonl", &["{}"]);
        let old_rollout = write_fixture(&home, "sessions/rollout-v1.jsonl", &["{}"]);

        let old = create_index(&home, 1);
        insert_index_row(
            &old,
            "old",
            &old_rollout.to_string_lossy(),
            "Old",
            "",
            1_000,
            2_000,
            0,
        );
        drop(old);

        let connection = create_index(&home, 10);
        connection
            .execute(
                "insert into threads (
                    id, rollout_path, created_at, updated_at, cwd, title,
                    first_user_message, archived, created_at_ms, updated_at_ms
                ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, null, null)",
                rusqlite::params![
                    "new",
                    rollout.to_string_lossy(),
                    1_500,
                    2_500,
                    "C:\\work",
                    "New",
                    "",
                ],
            )
            .unwrap();

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "new");
        assert_eq!(sessions[0].created_at, 1_500_000);
        assert_eq!(sessions[0].updated_at, 2_500_000);

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn falls_back_to_scan_when_index_is_corrupt() {
        let home = fixture_home("corrupt-index");
        write_fixture(
            &home,
            "sessions/rollout-corrupt.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"scan-me"}}"#],
        );
        std::fs::write(home.join("state_5.sqlite"), b"not a database").unwrap();

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "scan-me");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn reads_locked_index_from_a_copy() {
        let home = fixture_home("locked-index");
        let rollout = write_fixture(&home, "sessions/rollout-locked.jsonl", &["{}"]);

        {
            let connection = create_index(&home, 5);
            insert_index_row(
                &connection,
                "locked",
                &rollout.to_string_lossy(),
                "Locked",
                "",
                1_700_000_000_000,
                1_700_000_100_000,
                0,
            );
            connection
                .execute_batch("pragma journal_mode = delete;")
                .unwrap();
            connection.execute_batch("begin exclusive;").unwrap();

            let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
            assert_eq!(sessions.len(), 1);
            assert_eq!(sessions[0].id, "locked");
            assert_eq!(sessions[0].title, "Locked");
        }

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn merges_index_root_with_fallback_root() {
        let index_home = fixture_home("merge-index");
        let index_rollout = write_fixture(&index_home, "sessions/rollout-index.jsonl", &["{}"]);
        let index = create_index(&index_home, 5);
        insert_index_row(
            &index,
            "indexed",
            &index_rollout.to_string_lossy(),
            "Indexed",
            "",
            1_700_000_000_000,
            1_700_000_100_000,
            0,
        );

        let scan_home = fixture_home("merge-scan");
        write_fixture(
            &scan_home,
            "sessions/rollout-scanned.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"scanned"}}"#],
        );

        let sessions =
            list_sessions_from_roots(vec![windows_root(&index_home), windows_root(&scan_home)]);
        let ids: Vec<_> = sessions.iter().map(|session| session.id.as_str()).collect();
        assert_eq!(ids.len(), 2);
        assert!(ids.contains(&"indexed"));
        assert!(ids.contains(&"scanned"));

        let _ = std::fs::remove_dir_all(&index_home);
        let _ = std::fs::remove_dir_all(&scan_home);
    }

    #[test]
    fn deduplicates_sessions_across_roots() {
        let home = fixture_home("dedupe");
        let rollout = write_fixture(&home, "sessions/rollout-dedupe.jsonl", &["{}"]);
        let connection = create_index(&home, 5);
        insert_index_row(
            &connection,
            "dedupe",
            &rollout.to_string_lossy(),
            "Dedupe",
            "",
            1_700_000_000_000,
            1_700_000_100_000,
            0,
        );

        let sessions = list_sessions_from_roots(vec![windows_root(&home), windows_root(&home)]);
        assert_eq!(sessions.len(), 1);

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn missing_root_returns_empty_list() {
        let home = fixture_home("missing");

        let sessions = list_sessions_from_roots(vec![windows_root(&home.join("absent"))]);
        assert!(sessions.is_empty());

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn unavailable_root_does_not_break_others() {
        let home = fixture_home("resilient");
        write_fixture(
            &home,
            "sessions/rollout-valid.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"valid"}}"#],
        );

        let sessions = list_sessions_from_roots(vec![
            windows_root(&home.join("absent")),
            windows_root(&home),
        ]);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "valid");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn builds_roots_from_override_and_keeps_origin() {
        let home = fixture_home("roots");
        let windows_path = home.join(".codex");
        std::fs::create_dir_all(&windows_path).unwrap();
        let wsl_path = PathBuf::from("\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex");
        let value = format!("{};{}", windows_path.display(), wsl_path.display());

        let roots = roots_from_env(Some(&value), None).unwrap();
        assert_eq!(roots.len(), 2);
        assert_eq!(roots[0].origin, SessionOrigin::windows());
        assert_eq!(roots[1].origin, SessionOrigin::wsl("Ubuntu"));
        assert_eq!(
            roots[1].unc_root.as_deref(),
            Some("\\\\wsl.localhost\\Ubuntu")
        );

        let home_roots = roots_from_env(None, Some(&windows_path.to_string_lossy())).unwrap();
        assert_eq!(home_roots.len(), 1);
        assert_eq!(home_roots[0].origin, SessionOrigin::windows());

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn maps_wsl_rollout_paths_to_unc() {
        let root = build_root(
            PathBuf::from("\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex"),
            SessionOrigin::wsl("Ubuntu"),
        );
        assert_eq!(
            resolve_rollout_path(&root, "/home/user/.codex/sessions/rollout-1.jsonl"),
            PathBuf::from(
                "\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\sessions\\rollout-1.jsonl"
            )
        );
        assert_eq!(
            origin_for_path(Path::new("\\\\wsl$\\Debian\\home\\user\\.codex")),
            SessionOrigin::wsl("Debian")
        );
        assert_eq!(
            origin_for_path(Path::new("C:\\Users\\user\\.codex")),
            SessionOrigin::windows()
        );

        let wsl = serde_json::to_value(SessionOrigin::wsl("Ubuntu")).unwrap();
        assert_eq!(wsl["platform"], "wsl");
        assert_eq!(wsl["distro"], "Ubuntu");
        let windows = serde_json::to_value(SessionOrigin::windows()).unwrap();
        assert_eq!(windows["platform"], "windows");
        assert!(windows.get("distro").is_none());
    }

    #[test]
    fn missing_wsl_distro_has_no_home_dirs() {
        assert!(wsl_home_dirs("rewind-definitely-missing-distro").is_empty());
    }

    #[test]
    fn discovery_does_not_panic() {
        let _ = discover_roots();
    }

    #[test]
    fn normalizes_verbatim_display_paths() {
        assert_eq!(
            normalize_display_path(r"\\?\C:\Users\illia\project"),
            "C:/Users/illia/project"
        );
        assert_eq!(
            normalize_display_path(r"\\.\C:\Users\illia\project"),
            "C:/Users/illia/project"
        );
        assert_eq!(
            normalize_display_path(r"\\?\UNC\server\share\project"),
            r"\\server\share\project"
        );
        assert_eq!(normalize_display_path("/home/user/project"), "/home/user/project");
        assert_eq!(normalize_display_path("  "), "");
    }

    #[test]
    fn normalizes_verbatim_directory_from_rollout() {
        let home = fixture_home("verbatim-scan");
        write_fixture(
            &home,
            "sessions/rollout-verbatim.jsonl",
            &[r#"{"type":"session_meta","payload":{"id":"verbatim","cwd":"\\\\?\\C:\\work\\verbatim"}}"#],
        );

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].directory, "C:/work/verbatim");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn normalizes_verbatim_directory_from_index() {
        let home = fixture_home("verbatim-index");
        let rollout = write_fixture(&home, "sessions/rollout-verbatim.jsonl", &["{}"]);
        let connection = create_index(&home, 5);
        connection
            .execute(
                "insert into threads (
                    id, rollout_path, cwd, title, archived
                ) values (?1, ?2, ?3, ?4, 0)",
                rusqlite::params![
                    "verbatim-index",
                    rollout.to_string_lossy(),
                    r"\\?\C:\work\indexed",
                    "Indexed",
                ],
            )
            .unwrap();
        drop(connection);

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].directory, "C:/work/indexed");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn limits_long_titles_with_ellipsis() {
        let home = fixture_home("long-title");
        let long_title = "x".repeat(TITLE_LIMIT + 200);
        let lines = vec![
            r#"{"type":"session_meta","payload":{"id":"long-title"}}"#.to_string(),
            format!(
                r#"{{"type":"response_item","payload":{{"type":"message","role":"user","content":[{{"type":"input_text","text":"{long_title}"}}]}}}}"#
            ),
        ];
        let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
        write_fixture(&home, "sessions/rollout-long.jsonl", &refs);

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        let title = &sessions[0].title;
        assert_eq!(title.chars().count(), TITLE_LIMIT + 1);
        assert!(title.ends_with('…'));

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn caches_index_between_calls() {
        let home = fixture_home("cache-hit");
        let rollout = write_fixture(&home, "sessions/rollout-cached.jsonl", &["{}"]);
        let connection = create_index(&home, 5);
        insert_index_row(
            &connection,
            "cached",
            &rollout.to_string_lossy(),
            "Cached",
            "",
            1_700_000_000_000,
            1_700_000_100_000,
            0,
        );
        drop(connection);

        let roots = vec![windows_root(&home)];
        let first = list_sessions_from_roots(roots.clone());
        assert_eq!(first.len(), 1);

        std::fs::remove_file(&rollout).unwrap();
        let second = list_sessions_from_roots(roots);
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].id, "cached");

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn refreshes_index_cache_when_file_changes() {
        let home = fixture_home("cache-invalidate");
        let first_rollout = write_fixture(&home, "sessions/rollout-one.jsonl", &["{}"]);
        let connection = create_index(&home, 5);
        insert_index_row(
            &connection,
            "one",
            &first_rollout.to_string_lossy(),
            "One",
            "",
            1_700_000_000_000,
            1_700_000_100_000,
            0,
        );
        drop(connection);

        let roots = vec![windows_root(&home)];
        assert_eq!(list_sessions_from_roots(roots.clone()).len(), 1);

        let second_rollout = write_fixture(&home, "sessions/rollout-two.jsonl", &["{}"]);
        let connection = Connection::open(home.join("state_5.sqlite")).unwrap();
        insert_index_row(
            &connection,
            "two",
            &second_rollout.to_string_lossy(),
            "Two",
            "",
            1_700_000_000_000,
            1_700_000_200_000,
            0,
        );
        drop(connection);

        let sessions = list_sessions_from_roots(roots);
        let ids: Vec<_> = sessions.iter().map(|session| session.id.as_str()).collect();
        assert_eq!(ids.len(), 2);
        assert!(ids.contains(&"one"));
        assert!(ids.contains(&"two"));

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn keeps_only_existing_rollouts_for_large_index() {
        let home = fixture_home("large-index");
        let mut rollouts = Vec::new();
        for index in 0..5 {
            rollouts.push(write_fixture(
                &home,
                &format!("sessions/rollout-existing-{index}.jsonl"),
                &["{}"],
            ));
        }

        let connection = create_index(&home, 5);
        for index in 0..5 {
            insert_index_row(
                &connection,
                &format!("existing-{index}"),
                &rollouts[index].to_string_lossy(),
                &format!("Existing {index}"),
                "",
                1_700_000_000_000,
                1_700_000_100_000 + index as i64,
                0,
            );
        }
        for index in 0..495 {
            insert_index_row(
                &connection,
                &format!("missing-{index}"),
                &home
                    .join("sessions")
                    .join(format!("rollout-missing-{index}.jsonl"))
                    .to_string_lossy(),
                &format!("Missing {index}"),
                "",
                1_700_000_000_000,
                1_700_000_100_000,
                0,
            );
        }
        drop(connection);

        let sessions = list_sessions_from_roots(vec![windows_root(&home)]);
        assert_eq!(sessions.len(), 5);
        assert!(sessions
            .iter()
            .all(|session| session.id.starts_with("existing-")));

        let _ = std::fs::remove_dir_all(&home);
    }
}
