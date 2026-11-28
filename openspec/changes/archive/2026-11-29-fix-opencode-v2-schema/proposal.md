# Proposal

## Why

opencode 2.x (2.4.2 на машине разработчика) хранит сессии в таблицах `session_v2` / `session_message` / `session_part`, а приложение читает только устаревшие `session` / `message` / `part`. Из-за этого 19 сессий, созданных после обновления opencode, вообще не видны в окне выбора: самый свежий opencode-раздел датирован 2026-11-24, хотя в `session_v2` есть сессии вплоть до текущей.

## What Changes

- `opencode_list_sessions` собирает список из `session_v2` (архивные скрыты), а при БД без v2-таблиц остаётся прежний путь через `session`; дубли по `id` отбрасываются, так как 53 старые сессии присутствуют в обеих схемах.
- `opencode_load_session` отдаёт сообщения и части из `session_message` / `session_part` в существующем JSON-контракте `RawSession`, чтобы фронтенд не зависел от версии схемы.
- Адаптер opencode строит `session.v1` из v2: роль из `session_message.type`, текст — из `data.text` и частей `text` / `reasoning`, инструменты — из частей `tool` с маппингом имён (`shell`, `read`, `edit`, `write`, `execute`, `grep`, `glob`, …) и статусом из `state.status`.
- План реконструкции ФС для v2 строится по `session_message.data.snapshot.start` / `end` (и списку `files`); дельты по-прежнему берутся из git-снапшотов `~/.local/share/opencode/snapshot/<project_id>`, которые для v2-сессий на месте.
- Формат `session.v1`, контракты интерфейса и поведение таймлайна не меняются.

Вне рамок: миграция или запись в БД opencode, расшифровка `compaction` / `synthetic` сообщений, отдельная поддержка `workspace_id` и worktree-сессий сверх текущего резолва рабочей директории.

## Capabilities

### New Capabilities

- `opencode-sessions`: обнаружение, список, загрузка и нормализация сессий opencode независимо от версии схемы БД, включая восстановление состояния файлов по снапшотам.

### Modified Capabilities

Нет: общий контракт `fs-reconstruction` не меняется — новый источник предоставляет дельты в уже описанном виде.

## Impact

- `src-tauri/src/opencode.rs` — выбор схемы, SQL для `session_v2` / `session_message` / `session_part`, нормализация в существующие `RawSession` / `SessionSummary`.
- `src/core/adapters/opencode.ts` — разбор v2-сообщений и частей, `buildOpencodeSnapshotPlan` для message-снапшотов, маппинг инструментов.
- `src/core/sessionLoader.ts` — типы `OpencodeRawSession` и загрузка дельт без изменений контракта.
- Тесты: Rust на v2-фикстуру (список, деталь, архивные, дубли с legacy), unit-тесты адаптера на реальную v2-фикстуру, e2e «свежая opencode-сессия открывается и проигрывается».
- Документация: `README.md` (текущий статус и ограничения по схеме), `GLOSSARY.md` при необходимости.
- Совместимость: 53 сессии, которые открываются сейчас, продолжают открываться; новых зависимостей нет.
