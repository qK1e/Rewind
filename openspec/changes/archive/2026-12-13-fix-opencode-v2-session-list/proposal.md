# Proposal

## Why

На актуальной схеме opencode (`session_v2` / `session_message` / `session_part`) список сессий не открывается: `opencode_list_sessions` возвращает `no such table: session`. `has_v2_schema()` проверяет только наличие трёх v2-таблиц и потому выбирает `V2_LIST_SQL`, а тот содержит `union all ... from session ...` для устаревших сессий. В свежих версиях opencode таблицу `session` удалили полностью, поэтому UNION падает, хотя сами v2-сессии читаются.

Воспроизведено на реальной базе `~/.local/share/opencode/opencode.db`: `session_v2` содержит 18 сессий, таблицы `session` нет, `V2_LIST_SQL` завершается ошибкой `no such table: session`, а v2-only запрос к `session_v2` отдаёт те же 18 сессий.

## What Changes

- Список сессий opencode SHALL строиться, когда в базе есть только v2-таблицы и устаревшей `session` нет.
- Устаревшая часть `union all ... from session ...` MUST включаться только если таблица `session` реально существует (проверка через `sqlite_master`); при её отсутствии SHALL использоваться v2-only запрос.
- Фолбэк `load_legacy_session` SHALL NOT обращаться к несуществующим таблицам: при отсутствии `session` / `message` / `part` загрузка v2-сессии MUST NOT завершаться ошибкой `no such table`, а ненайденная сессия SHALL давать понятный результат.
- Поведение баз, где устаревшая `session` есть (обе схемы), SHALL сохраниться: объединение без дублей по `id`, скрытие архивных, порядок по времени обновления от новых к старым.
- Поведение SHALL быть закреплено тестом на базе только со схемой v2 (без `session`), помимо существующих тестов обеих схем.

## Capabilities

### New Capabilities

Нет.

### Modified Capabilities

- `opencode-sessions`: список сессий строится при наличии только v2-таблиц; устаревшая `session` подключается лишь когда существует.

## Impact

- `src-tauri/src/opencode.rs` — `has_v2_schema` / выбор SQL списка (`opencode_list_sessions`), `V2_LIST_SQL`, фолбэк `load_legacy_session`.
- Тесты `src-tauri/src/opencode.rs` — новый кейс «только v2-таблицы, без `session`».
- Не меняется: загрузка и нормализация v2-сессий, реконструкция ФС, контракт `RawSession`, поведение баз с устаревшей схемой.
