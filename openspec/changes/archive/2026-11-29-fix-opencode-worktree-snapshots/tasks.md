# Tasks

## 1. Rust: таймлайн переключений директории

- [x] 1.1 Читать `session_message` типа `location-switched`, разбирать `previous.location.directory` и `location.directory` и возвращать их в новом необязательном поле `RawSession.locations`; проверить Rust-тестом порядок, `from`/`to` и отсутствие таких сообщений среди событий

## 2. TS: рабочая директория шага

- [x] 2.1 Расширить `OpencodeRawSession` полем `locations`, реализовать `directoryAt(timestamp)` и резолвить пути инструментов и `snapshot.files` относительно директории шага; проверить unit-тестами переключение в worktree, возврат обратно и сессию без переключений

## 3. TS: снапшоты по worktree шага

- [x] 3.1 Добавить `worktree` в `OpencodeSnapshotStep`, заполнять его для v2 по времени сообщения и использовать в `loadOpencodeDeltas` при вызове `opencode_snapshot_delta`; проверить unit-тестами, что вызываются разные worktree для шагов до и после переключения, а v1-план не меняется

## 4. TS: патч-фолбэк v2

- [x] 4.1 Читать `state.metadata.files[]` v2 в `readToolEvent`, собирать `patchChanges` (`path`, `diff`, `kind`) и `patch`, резолвить пути по директории шага и пропускать записи без патча; проверить unit-тестами один файл, несколько файлов, отсутствие патча и сохранение конфликта без дельты
- [x] 4.2 Показывать diff для конфликтного шага с патчем: шаг без реконструкции открывается в режиме «только diff», чтобы панель кода не оставалась пустой

## 5. Интеграция, e2e и документация

- [x] 5.1 Добавить e2e на мок v2-сессии с `location-switched`: шаг в worktree открывается с путём worktree, а при отсутствии дельты показывает unified diff из `metadata.files`
- [x] 5.2 Обновить `README.md`: работа с worktree-сессиями, патч-фолбэк v2 и ограничение с несколькими edit в одном сообщении
- [x] 5.3 Прогнать `npm run check`, `cargo test` в `src-tauri`, `npm run test:e2e` и `npm run build`, устранив регрессии

## Workflow follow-up

- Заархивировать change после ревью и проверки.
