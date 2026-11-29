use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SnapshotFileDelta {
    pub path: String,
    pub kind: String,
    pub before: Option<String>,
    pub after: Option<String>,
    pub binary: bool,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDeltaStep {
    pub event_id: String,
    /// Рабочая директория шага, если она отличается от директории сессии.
    #[serde(default)]
    pub worktree: Option<String>,
    pub before_tree: String,
    pub after_tree: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotStepDelta {
    pub event_id: String,
    pub files: Vec<SnapshotFileDelta>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDeltaBatch {
    pub steps: Vec<SnapshotStepDelta>,
    pub unavailable: Option<String>,
}

fn snapshot_root() -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("REWIND_OPENCODE_SNAPSHOT") {
        return Ok(PathBuf::from(custom));
    }

    if let Ok(db) = std::env::var("REWIND_OPENCODE_DB") {
        let db = PathBuf::from(db);
        if let Some(parent) = db.parent() {
            return Ok(parent.join("snapshot"));
        }
    }

    let home =
        std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| {
            "cannot resolve home directory; set REWIND_OPENCODE_SNAPSHOT".to_string()
        })?;

    Ok(PathBuf::from(home)
        .join(".local")
        .join("share")
        .join("opencode")
        .join("snapshot"))
}

fn normalize_for_compare(path: &str) -> String {
    path.replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

fn read_worktree(config: &Path) -> Option<String> {
    let text = std::fs::read_to_string(config).ok()?;
    for line in text.lines() {
        let line = line.trim();
        let Some(value) = line.strip_prefix("worktree") else {
            continue;
        };
        let Some(value) = value.trim_start().strip_prefix('=') else {
            continue;
        };
        return Some(value.trim().trim_matches('"').to_string());
    }
    None
}

pub(crate) fn resolve_snapshot_repo(
    root: &Path,
    project_id: &str,
    worktree: &str,
) -> Result<PathBuf, String> {
    let project_dir = root.join(project_id);
    if !project_dir.is_dir() {
        return Err(format!(
            "snapshot project {} not found at {}",
            project_id,
            project_dir.display()
        ));
    }

    let target = normalize_for_compare(worktree);
    let mut best: Option<(SystemTime, PathBuf)> = None;
    let entries = std::fs::read_dir(&project_dir)
        .map_err(|error| format!("failed to read {}: {error}", project_dir.display()))?;

    for entry in entries {
        let entry = entry.map_err(|error| format!("failed to read snapshot entry: {error}"))?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(candidate) = read_worktree(&path.join("config")) else {
            continue;
        };
        if normalize_for_compare(&candidate) != target {
            continue;
        }
        let modified = std::fs::metadata(&path)
            .and_then(|metadata| metadata.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        if best.as_ref().is_none_or(|(time, _)| modified > *time) {
            best = Some((modified, path));
        }
    }

    best.map(|(_, path)| path).ok_or_else(|| {
        format!(
            "snapshot repository for worktree {} not found in {}",
            worktree,
            project_dir.display()
        )
    })
}

/// У GUI-приложения дочерний консольный процесс открывает окно консоли, если его
/// не подавить флагом `CREATE_NO_WINDOW`; иначе каждый вызов `git` мигает терминалом.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn git_command(git_dir: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .arg("--git-dir")
        .arg(git_dir)
        .arg("--no-pager")
        .arg("-c")
        .arg("core.quotepath=false")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn git(git_dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = git_command(git_dir)
        .args(args)
        .output()
        .map_err(|error| format!("failed to run git: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "git {} failed: {}",
            args.join(" "),
            stderr.trim()
        ));
    }

    Ok(output.stdout)
}

fn ensure_tree(git_dir: &Path, tree: &str) -> Result<(), String> {
    let output = git(git_dir, &["cat-file", "-t", tree])?;
    let kind = String::from_utf8_lossy(&output).trim().to_string();
    if kind != "tree" {
        return Err(format!("{tree} is not a tree object (got {kind})"));
    }
    Ok(())
}

/// Изменение файла в шаге вместе с oid блобов до и после.
/// `git diff --raw` отдаёт oid сразу, поэтому отдельный `ls-tree` на каждый путь не нужен.
struct SnapshotChange {
    relative: String,
    kind: &'static str,
    before_oid: Option<String>,
    after_oid: Option<String>,
}

/// Читает список изменений шага одним вызовом `git diff`.
fn snapshot_changes(
    git_dir: &Path,
    before_tree: &str,
    after_tree: &str,
) -> Result<Vec<SnapshotChange>, String> {
    let output = git(
        git_dir,
        &[
            "diff",
            "--raw",
            "--no-abbrev",
            "-z",
            "--no-renames",
            before_tree,
            after_tree,
        ],
    )?;

    Ok(parse_raw_diff(&output))
}

/// Разбирает `git diff --raw -z`: заголовок `:<old_mode> <new_mode> <old_oid> <new_oid> <status>`
/// и путь, оба поля с завершающим NUL.
fn parse_raw_diff(output: &[u8]) -> Vec<SnapshotChange> {
    let fields: Vec<&[u8]> = output
        .split(|byte| *byte == 0)
        .filter(|field| !field.is_empty())
        .collect();

    let mut changes = Vec::new();
    let mut index = 0;
    while index + 1 < fields.len() {
        let header = String::from_utf8_lossy(fields[index]);
        let relative = String::from_utf8_lossy(fields[index + 1]).to_string();
        index += 2;

        let mut parts = header.trim_start_matches(':').split(' ');
        let _old_mode = parts.next();
        let _new_mode = parts.next();
        let old_oid = parts.next().unwrap_or_default();
        let new_oid = parts.next().unwrap_or_default();
        let status = parts.next().unwrap_or_default().chars().next().unwrap_or('M');

        let kind = match status {
            'A' => "create",
            'D' => "delete",
            _ => "modify",
        };

        changes.push(SnapshotChange {
            relative,
            kind,
            before_oid: (status != 'A' && !old_oid.is_empty()).then(|| old_oid.to_string()),
            after_oid: (status != 'D' && !new_oid.is_empty()).then(|| new_oid.to_string()),
        });
    }

    changes
}

/// Читает блобы одним процессом `git cat-file --batch` в порядке `oids`.
/// Отдельный запуск git на каждый файл на больших сессиях означал бы тысячи процессов.
fn read_blobs(git_dir: &Path, oids: &[String]) -> Result<Vec<Vec<u8>>, String> {
    if oids.is_empty() {
        return Ok(Vec::new());
    }

    let mut child = git_command(git_dir)
        .arg("cat-file")
        .arg("--batch")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("failed to run git: {error}"))?;

    let mut input = String::new();
    for oid in oids {
        input.push_str(oid);
        input.push('\n');
    }

    // stdin пишется отдельным потоком: большой ответ git заполняет пайп, и без
    // читателя обе стороны ждут друг друга.
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "git cat-file stdin unavailable".to_string())?;
    let writer = std::thread::spawn(move || {
        let mut stdin = stdin;
        stdin.write_all(input.as_bytes())
    });

    let output = child
        .wait_with_output()
        .map_err(|error| format!("failed to run git: {error}"))?;
    let written = writer
        .join()
        .map_err(|_| "git cat-file stdin thread panicked".to_string())?;

    if !output.status.success() {
        return Err(format!(
            "git cat-file --batch failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    written.map_err(|error| format!("failed to write to git cat-file: {error}"))?;

    parse_batch_output(&output.stdout, oids.len())
}

/// Разбирает вывод `git cat-file --batch`: `<oid> blob <size>\n<content>\n` на объект.
fn parse_batch_output(output: &[u8], count: usize) -> Result<Vec<Vec<u8>>, String> {
    let mut blobs = Vec::with_capacity(count);
    let mut cursor = 0;

    for _ in 0..count {
        let newline = output[cursor..]
            .iter()
            .position(|byte| *byte == b'\n')
            .ok_or_else(|| "git cat-file returned truncated output".to_string())?;
        let header_end = cursor + newline;
        let header = String::from_utf8_lossy(&output[cursor..header_end]).to_string();
        cursor = header_end + 1;

        let mut parts = header.split(' ');
        let name = parts.next().unwrap_or_default();
        let kind = parts.next().unwrap_or_default();
        if kind == "missing" {
            return Err(format!("snapshot object {name} not found"));
        }
        if kind != "blob" {
            return Err(format!("snapshot object {name} is not a blob (got {kind})"));
        }

        let size: usize = parts
            .next()
            .and_then(|value| value.parse().ok())
            .ok_or_else(|| format!("git cat-file returned invalid size for {name}"))?;
        let end = cursor + size;
        if end > output.len() {
            return Err(format!("git cat-file returned truncated blob {name}"));
        }

        blobs.push(output[cursor..end].to_vec());
        cursor = end + 1;
    }

    Ok(blobs)
}

fn is_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8000).any(|byte| *byte == 0) || std::str::from_utf8(bytes).is_err()
}

fn absolute_path(worktree: &str, relative: &str) -> String {
    let relative = relative.replace('\\', "/");
    if Path::new(&relative).is_absolute() {
        return relative;
    }
    let worktree = worktree.replace('\\', "/");
    format!("{}/{}", worktree.trim_end_matches('/'), relative.trim_start_matches('/'))
}

pub(crate) fn snapshot_delta(
    git_dir: &Path,
    worktree: &str,
    before_tree: &str,
    after_tree: &str,
) -> Result<Vec<SnapshotFileDelta>, String> {
    let changes = snapshot_changes(git_dir, before_tree, after_tree)?;

    let mut oids = Vec::with_capacity(changes.len() * 2);
    for change in &changes {
        oids.extend(change.before_oid.iter().cloned());
        oids.extend(change.after_oid.iter().cloned());
    }
    let mut blobs = read_blobs(git_dir, &oids)?.into_iter();

    let mut deltas = Vec::with_capacity(changes.len());
    for change in changes {
        let before_bytes = change.before_oid.as_ref().and_then(|_| blobs.next());
        let after_bytes = change.after_oid.as_ref().and_then(|_| blobs.next());

        let binary = before_bytes
            .iter()
            .chain(after_bytes.iter())
            .any(|bytes| is_binary(bytes));

        let before = before_bytes
            .filter(|_| !binary)
            .and_then(|bytes| String::from_utf8(bytes).ok());
        let after = after_bytes
            .filter(|_| !binary)
            .and_then(|bytes| String::from_utf8(bytes).ok());

        deltas.push(SnapshotFileDelta {
            path: absolute_path(worktree, &change.relative),
            kind: change.kind.to_string(),
            before,
            after,
            binary,
        });
    }

    Ok(deltas)
}

pub(crate) fn snapshot_tree(
    git_dir: &Path,
    worktree: &str,
    tree: &str,
) -> Result<Vec<String>, String> {
    ensure_tree(git_dir, tree)?;
    let output = git(git_dir, &["ls-tree", "-r", "--name-only", "-z", tree])?;
    Ok(output
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| absolute_path(worktree, &String::from_utf8_lossy(path)))
        .collect())
}

/// Ошибка означает, что снапшоты недоступны целиком, а не один шаг.
fn snapshot_unavailable(error: &str) -> bool {
    const MARKERS: [&str; 7] = [
        "not found",
        "not a valid object name",
        "bad object",
        "unable to read tree",
        "could not get object info",
        "could not read",
        "does not exist",
    ];
    let lower = error.to_lowercase();
    MARKERS.iter().any(|marker| lower.contains(marker))
}

/// Читает дельты шагов по порядку и прекращает обход при недоступности снапшотов.
/// Репозиторий резолвится один раз на каждую встреченную рабочую директорию.
pub(crate) fn snapshot_deltas(
    root: &Path,
    project_id: &str,
    default_worktree: &str,
    steps: &[SnapshotDeltaStep],
) -> SnapshotDeltaBatch {
    let mut repos: HashMap<String, Result<PathBuf, String>> = HashMap::new();
    let mut collected = Vec::new();

    for step in steps {
        let worktree = step.worktree.as_deref().unwrap_or(default_worktree);
        let repo = repos
            .entry(worktree.to_string())
            .or_insert_with(|| resolve_snapshot_repo(root, project_id, worktree));

        let git_dir = match repo {
            Ok(path) => path,
            Err(error) => {
                return SnapshotDeltaBatch {
                    steps: collected,
                    unavailable: Some(error.clone()),
                };
            }
        };

        match snapshot_delta(git_dir, worktree, &step.before_tree, &step.after_tree) {
            Ok(files) => collected.push(SnapshotStepDelta {
                event_id: step.event_id.clone(),
                files,
            }),
            Err(error) => {
                if snapshot_unavailable(&error) {
                    return SnapshotDeltaBatch {
                        steps: collected,
                        unavailable: Some(error),
                    };
                }
            }
        }
    }

    SnapshotDeltaBatch {
        steps: collected,
        unavailable: None,
    }
}

#[tauri::command]
pub async fn opencode_snapshot_delta(
    project_id: String,
    worktree: String,
    before_tree: String,
    after_tree: String,
) -> Result<Vec<SnapshotFileDelta>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = snapshot_root()?;
        let repo = resolve_snapshot_repo(&root, &project_id, &worktree)?;
        snapshot_delta(&repo, &worktree, &before_tree, &after_tree)
    })
    .await
    .map_err(|error| format!("snapshot task failed: {error}"))?
}

#[tauri::command]
pub async fn opencode_snapshot_deltas(
    project_id: String,
    worktree: String,
    steps: Vec<SnapshotDeltaStep>,
) -> Result<SnapshotDeltaBatch, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = snapshot_root()?;
        Ok(snapshot_deltas(&root, &project_id, &worktree, &steps))
    })
    .await
    .map_err(|error| format!("snapshot task failed: {error}"))?
}

#[tauri::command]
pub async fn opencode_snapshot_tree(
    project_id: String,
    worktree: String,
    tree: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = snapshot_root()?;
        let repo = resolve_snapshot_repo(&root, &project_id, &worktree)?;
        snapshot_tree(&repo, &worktree, &tree)
    })
    .await
    .map_err(|error| format!("snapshot task failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::process::Command;

    fn git_in(dir: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(dir)
            .args(args)
            .env("GIT_AUTHOR_NAME", "Rewind")
            .env("GIT_AUTHOR_EMAIL", "rewind@example.com")
            .env("GIT_COMMITTER_NAME", "Rewind")
            .env("GIT_COMMITTER_EMAIL", "rewind@example.com")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "rewind-snapshot-{}-{name}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn commit_files(project: &Path, message: &str) -> String {
        git_in(project, &["add", "-A"]);
        git_in(project, &["commit", "-m", message]);
        git_in(project, &["rev-parse", "HEAD^{tree}"])
    }

    fn snapshot_repo_named(
        root: &Path,
        project_id: &str,
        name: &str,
        worktree: &Path,
    ) -> PathBuf {
        let repo = root.join(project_id).join(name);
        fs::create_dir_all(&repo).unwrap();
        git_in(&repo, &["init", "--bare"]);
        let project_git = worktree.join(".git").join("objects");
        fs::create_dir_all(repo.join("objects").join("info")).unwrap();
        fs::write(repo.join("objects").join("info").join("alternates"), project_git.display().to_string()).unwrap();
        fs::write(
            repo.join("config"),
            format!(
                "[core]\n\tworktree = {}\n",
                worktree.display().to_string().replace('\\', "/")
            ),
        )
        .unwrap();
        repo
    }

    fn snapshot_repo(root: &Path, project_id: &str, worktree: &Path) -> PathBuf {
        snapshot_repo_named(root, project_id, "repo", worktree)
    }

    #[test]
    fn resolves_snapshot_repo_by_normalized_worktree() {
        let root = temp_dir("resolve");
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        git_in(&project, &["init"]);
        let repo = snapshot_repo(&root, "project-id", &project);

        let found = resolve_snapshot_repo(&root, "project-id", &project.display().to_string())
            .unwrap();
        assert_eq!(found, repo);

        let with_separators = project.display().to_string().replace('\\', "/").to_uppercase();
        assert_eq!(
            resolve_snapshot_repo(&root, "project-id", &with_separators).unwrap(),
            repo
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn returns_error_when_snapshot_project_is_missing() {
        let root = temp_dir("missing");
        assert!(resolve_snapshot_repo(&root, "absent", "C:/project").is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn builds_create_modify_delete_and_binary_deltas() {
        let root = temp_dir("delta");
        let project = root.join("project");
        fs::create_dir_all(project.join("src")).unwrap();
        git_in(&project, &["init"]);
        fs::write(project.join("src").join("a.txt"), "one").unwrap();
        fs::write(project.join("src").join("b.txt"), "keep").unwrap();
        fs::write(project.join("data.bin"), [0u8, 1, 2]).unwrap();
        let before = commit_files(&project, "before");

        fs::write(project.join("src").join("a.txt"), "two").unwrap();
        fs::remove_file(project.join("src").join("b.txt")).unwrap();
        fs::write(project.join("src").join("c.txt"), "new").unwrap();
        fs::write(project.join("data.bin"), [0u8, 3, 4]).unwrap();
        let after = commit_files(&project, "after");

        let repo = snapshot_repo(&root, "project-id", &project);
        let deltas = snapshot_delta(&repo, &project.display().to_string(), &before, &after).unwrap();

        let a = deltas.iter().find(|delta| delta.path.ends_with("src/a.txt")).unwrap();
        assert_eq!(a.kind, "modify");
        assert_eq!(a.before.as_deref(), Some("one"));
        assert_eq!(a.after.as_deref(), Some("two"));
        assert!(!a.binary);

        let b = deltas.iter().find(|delta| delta.path.ends_with("src/b.txt")).unwrap();
        assert_eq!(b.kind, "delete");
        assert_eq!(b.before.as_deref(), Some("keep"));
        assert_eq!(b.after, None);

        let c = deltas.iter().find(|delta| delta.path.ends_with("src/c.txt")).unwrap();
        assert_eq!(c.kind, "create");
        assert_eq!(c.before, None);
        assert_eq!(c.after.as_deref(), Some("new"));

        let binary = deltas.iter().find(|delta| delta.path.ends_with("data.bin")).unwrap();
        assert!(binary.binary);
        assert_eq!(binary.before, None);
        assert_eq!(binary.after, None);

        let _ = fs::remove_dir_all(root);
    }

    fn step(event_id: &str, before: &str, after: &str) -> SnapshotDeltaStep {
        SnapshotDeltaStep {
            event_id: event_id.to_string(),
            worktree: None,
            before_tree: before.to_string(),
            after_tree: after.to_string(),
        }
    }

    #[test]
    fn reads_multiple_steps_in_order() {
        let root = temp_dir("batch");
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        git_in(&project, &["init"]);
        fs::write(project.join("a.txt"), "one").unwrap();
        let first = commit_files(&project, "first");
        fs::write(project.join("a.txt"), "two").unwrap();
        let second = commit_files(&project, "second");
        fs::write(project.join("b.txt"), "new").unwrap();
        let third = commit_files(&project, "third");
        snapshot_repo(&root, "project-id", &project);

        let batch = snapshot_deltas(
            &root,
            "project-id",
            &project.display().to_string(),
            &[
                step("event-1", &first, &second),
                step("event-2", &second, &third),
            ],
        );

        assert!(batch.unavailable.is_none());
        assert_eq!(batch.steps.len(), 2);
        assert_eq!(batch.steps[0].event_id, "event-1");
        assert!(batch.steps[0].files.iter().any(|file| file.path.ends_with("a.txt")));
        assert_eq!(batch.steps[1].event_id, "event-2");
        assert!(batch.steps[1].files.iter().any(|file| file.path.ends_with("b.txt")));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn resolves_snapshot_repo_per_step_worktree() {
        let root = temp_dir("step-worktree");
        let project_a = root.join("project-a");
        fs::create_dir_all(&project_a).unwrap();
        git_in(&project_a, &["init"]);
        fs::write(project_a.join("a.txt"), "one").unwrap();
        let a_before = commit_files(&project_a, "a-before");
        fs::write(project_a.join("a.txt"), "two").unwrap();
        let a_after = commit_files(&project_a, "a-after");

        let project_b = root.join("project-b");
        fs::create_dir_all(&project_b).unwrap();
        git_in(&project_b, &["init"]);
        fs::write(project_b.join("b.txt"), "one").unwrap();
        let b_before = commit_files(&project_b, "b-before");
        fs::write(project_b.join("b.txt"), "two").unwrap();
        let b_after = commit_files(&project_b, "b-after");

        snapshot_repo_named(&root, "project-id", "repo-a", &project_a);
        snapshot_repo_named(&root, "project-id", "repo-b", &project_b);

        let mut second = step("event-b", &b_before, &b_after);
        second.worktree = Some(project_b.display().to_string());
        let batch = snapshot_deltas(
            &root,
            "project-id",
            &project_a.display().to_string(),
            &[step("event-a", &a_before, &a_after), second],
        );

        assert!(batch.unavailable.is_none());
        assert_eq!(batch.steps.len(), 2);
        assert!(batch.steps[0].files.iter().any(|file| file.path.ends_with("a.txt")));
        assert!(batch.steps[1].files.iter().any(|file| file.path.ends_with("b.txt")));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn stops_at_first_unavailable_tree() {
        let root = temp_dir("early-exit");
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        git_in(&project, &["init"]);
        fs::write(project.join("a.txt"), "one").unwrap();
        let before = commit_files(&project, "before");
        fs::write(project.join("a.txt"), "two").unwrap();
        let after = commit_files(&project, "after");
        snapshot_repo(&root, "project-id", &project);
        let missing = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

        let batch = snapshot_deltas(
            &root,
            "project-id",
            &project.display().to_string(),
            &[
                step("event-missing", missing, &after),
                step("event-valid", &before, &after),
            ],
        );

        assert!(batch.steps.is_empty());
        assert!(batch.unavailable.is_some());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn keeps_deltas_collected_before_unavailable_tree() {
        let root = temp_dir("partial");
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        git_in(&project, &["init"]);
        fs::write(project.join("a.txt"), "one").unwrap();
        let before = commit_files(&project, "before");
        fs::write(project.join("a.txt"), "two").unwrap();
        let after = commit_files(&project, "after");
        snapshot_repo(&root, "project-id", &project);
        let missing = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

        let batch = snapshot_deltas(
            &root,
            "project-id",
            &project.display().to_string(),
            &[
                step("event-valid", &before, &after),
                step("event-missing", missing, &after),
            ],
        );

        assert_eq!(batch.steps.len(), 1);
        assert_eq!(batch.steps[0].event_id, "event-valid");
        assert!(batch.unavailable.is_some());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn lists_absolute_paths_from_tree() {        let root = temp_dir("tree");
        let project = root.join("project");
        fs::create_dir_all(project.join("src")).unwrap();
        git_in(&project, &["init"]);
        fs::write(project.join("src").join("a.txt"), "one").unwrap();
        let tree = commit_files(&project, "tree");
        let repo = snapshot_repo(&root, "project-id", &project);

        let paths = snapshot_tree(&repo, &project.display().to_string(), &tree).unwrap();
        assert!(paths.iter().any(|path| path.ends_with("src/a.txt")));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn normalizes_snapshot_paths_and_keeps_absolute_paths() {
        assert_eq!(
            absolute_path("C:\\work\\project\\", "src\\a.ts"),
            "C:/work/project/src/a.ts"
        );
        assert_eq!(
            absolute_path("C:/work/project", "D:/outside/a.ts"),
            "D:/outside/a.ts"
        );
        assert_eq!(
            normalize_for_compare("C:\\Work\\Project\\"),
            "c:/work/project"
        );
    }

    #[test]
    fn serializes_delta_fields_for_the_frontend() {
        let value = serde_json::to_value(SnapshotFileDelta {
            path: "C:/project/src/a.ts".to_string(),
            kind: "modify".to_string(),
            before: Some("old".to_string()),
            after: Some("new".to_string()),
            binary: false,
        })
        .unwrap();
        assert_eq!(value["path"], "C:/project/src/a.ts");
        assert_eq!(value["kind"], "modify");
        assert_eq!(value["before"], "old");
        assert_eq!(value["after"], "new");
        assert_eq!(value["binary"], false);
    }

    #[test]
    fn parses_raw_diff_records() {
        let modify = ":100644 100644 1111111111111111111111111111111111111111 2222222222222222222222222222222222222222 M\0src/a.txt\0";
        let create = ":000000 100644 0000000000000000000000000000000000000000 3333333333333333333333333333333333333333 A\0dir/b c.txt\0";
        let delete = ":100644 000000 4444444444444444444444444444444444444444 0000000000000000000000000000000000000000 D\0старый.txt\0";

        let changes = parse_raw_diff(format!("{modify}{create}{delete}").as_bytes());
        assert_eq!(changes.len(), 3);

        assert_eq!(changes[0].relative, "src/a.txt");
        assert_eq!(changes[0].kind, "modify");
        assert_eq!(changes[0].before_oid.as_deref(), Some("1111111111111111111111111111111111111111"));
        assert_eq!(changes[0].after_oid.as_deref(), Some("2222222222222222222222222222222222222222"));

        assert_eq!(changes[1].relative, "dir/b c.txt");
        assert_eq!(changes[1].kind, "create");
        assert_eq!(changes[1].before_oid, None);
        assert_eq!(changes[1].after_oid.as_deref(), Some("3333333333333333333333333333333333333333"));

        assert_eq!(changes[2].relative, "старый.txt");
        assert_eq!(changes[2].kind, "delete");
        assert_eq!(changes[2].before_oid.as_deref(), Some("4444444444444444444444444444444444444444"));
        assert_eq!(changes[2].after_oid, None);
    }

    #[test]
    fn parses_cat_file_batch_output() {
        let output = b"aaaa blob 3\none\nbbbb blob 0\n\n";
        let blobs = parse_batch_output(output, 2).unwrap();
        assert_eq!(blobs, vec![b"one".to_vec(), Vec::new()]);

        let missing = parse_batch_output(b"cccc missing\n", 1).unwrap_err();
        assert!(missing.contains("not found"));

        assert!(parse_batch_output(b"dddd blob 5\none", 1).is_err());
    }
}
