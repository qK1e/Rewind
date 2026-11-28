# Proposal

## Why

Сессия opencode 2.4.x может переключать рабочую директорию через `session_message` типа `location-switched`. В живом примере (`ses_ddcdb3de0ffewJxT57t4OIYxpT`) сессия стартовала в основном репозитории ReviewViewer, на `seq 116` ушла в worktree `fix-codex-file-change-add-content`, а на `seq 642` вернулась обратно.

`session_v2.directory` хранит только итоговую директорию, поэтому шаги, выполненные в worktree, получают пути основного репозитория, а git-снапшоты ищутся не в том snapshot-репозитории. `opencode_snapshot_delta` падает с `could not get object info`, шаг остаётся без дельты и показывает «конфликт патча».

При этом tool-вызов v2 уже содержит готовый unified diff в `state.metadata.files[]` (`file`, `patch`, `status`, `additions`, `deletions`), но адаптер читает только `state.metadata.filediff.patch`. В результате вместо diff в панели кода пусто и «0 строк».

## What Changes

- Rust: вернуть в `RawSession` хронологию переключений `location-switched` (время, откуда, куда).
- Адаптер: определять рабочую директорию по времени шага и резолвить пути инструментов и `snapshot.files` относительно неё.
- План снапшотов: каждый шаг v2 получает собственную рабочую директорию; загрузчик дельт использует её при вызове `opencode_snapshot_delta`.
- Адаптер: маппить `state.metadata.files[]` v2 в `patchChanges` и `patch`, чтобы при отсутствии реконструкции показывался unified diff.
- Тесты и документация.

Вне рамок: построение отдельной реконструированной дельты на каждый tool-вызов из `metadata.files[].patch` (первый и второй `edit` одного сообщения всё ещё могут оставаться конфликтными, но получат diff), засев из частичных `read`, отдельная поддержка `workspace_id`, миграции БД.

## Capabilities

### New Capabilities

Нет.

### Modified Capabilities

- `opencode-sessions`: добавляются требования о рабочей директории шага и патч-фолбэке v2, а требование о реконструкции ФС уточняется с учётом worktree.

## Impact

- `src-tauri/src/opencode.rs` — выборка `location-switched` и новое поле `RawSession`.
- `src/core/adapters/opencode.ts` — таймлайн директорий, резолв путей, рабочая директория шага, `patchChanges`.
- `src/core/sessionLoader.ts` — вызов `opencode_snapshot_delta` с директорией шага.
- `src/App.tsx` — конфликтный шаг с патчем открывается в режиме diff, а не пустым редактором.
- Тесты: Rust на `locations`, unit-тесты адаптера и загрузчика, e2e на worktree-сессию с патч-фолбэком.
- Документация: `README.md` (worktree-сессии, патч-фолбэк, ограничения).
