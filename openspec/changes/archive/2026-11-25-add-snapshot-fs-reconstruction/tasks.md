# Tasks

## 1. Контракт реконструкции и replay

- [x] 1.1 Добавить в `src/core/model.ts` типы `FileDelta`, `FsDelta` и опциональное `Session.fsDeltas`; проверить `npm run typecheck`.
- [x] 1.2 Реализовать применение `fsDeltas` в `src/core/engine/replay.ts`: `filesAt`, create/modify/delete, несколько файлов в шаге и приоритет дельты над tool-мутацией; покрыть unit-тестами в `src/core/__tests__/replay.test.ts` и прогнать `npm test`.
- [x] 1.3 Обновить `isFileChange`, `fileChangeIndices` и `sessionChangeIndices` для шагов с дельтами; покрыть тестами на изменение от `bash`, удаление и отсутствие ложных изменений; прогнать `npm test`.
- [x] 1.4 Добавить тест, что сессия без `fsDeltas` (универсальный JSON и Claude Code) воспроизводится по-старому через `VirtualFs`; прогнать `npm test`.

## 2. Rust-провайдер git-снапшотов

- [x] 2.1 Добавить `src-tauri/src/snapshot.rs`: поиск snapshot-репозитория по `projectId` и `worktree`, чтение `config`, выбор репозитория с нормализацией путей и регистра; покрыть Rust-тестами на временный каталог и прогнать `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] 2.2 Реализовать read-only вызовы `git` для tree-diff: список изменённых путей, `before`/`after` содержимое, `create`/`modify`/`delete`, пометка бинарных и нечитаемых файлов; покрыть тестами на fixture-репозиторий и прогнать `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] 2.3 Добавить Tauri-команды `opencode_snapshot_delta` и `opencode_snapshot_tree`, зарегистрировать их в `src-tauri/src/lib.rs`; проверить сериализацию ответа Rust-тестом и прогнать `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] 2.4 Добавить `project_id` в `SessionDetail` и выборку в `opencode_load_session`; обновить Rust-тест контракта JSON и прогнать `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] 2.5 Реализовать нормализацию путей снапшота в абсолютные пути приложения и разрешение относительных tool-путей от `session.directory`; покрыть Rust-тестами на Windows-разделители и путь вне worktree; прогнать `cargo test --manifest-path src-tauri/Cargo.toml`.

## 3. Opencode-адаптер и загрузчик

- [x] 3.1 Расширить `src/core/adapters/opencode.ts`: разбирать `step-start`, `step-finish` и `patch`, не создавая из них видимые `SessionEvent`, и сохранять `snapshotBefore`/`snapshotAfter`/`snapshotFiles`; покрыть тестами в `src/core/__tests__/opencode.test.ts` и прогнать `npm test`.
- [x] 3.2 Сгруппировать снапшоты по шагу и привязать кандидата дельты к последнему tool-событию шага, иначе к последнему событию; покрыть тестами на шаг с одним и несколькими инструментами; прогнать `npm test`.
- [x] 3.3 В `src/core/sessionLoader.ts` вызывать `opencode_snapshot_delta`, собирать `fsDeltas` и прикреплять их к `Session`; при ошибке, отсутствии git или снапшота продолжать без дельт; покрыть тестом с замоканным `invoke` и прогнать `npm test`.
- [x] 3.4 Проверить сквозное совпадение путей дельт и tool-вызовов на абсолютных и относительных путях; покрыть тестами и прогнать `npm test`.
- [x] 3.5 Убедиться, что разбор сессий без шаговых частей и сессий Claude Code не изменился; прогнать `npm test`.

## 4. UI, история и демо-сессия

- [x] 4.1 Обновить `src/App.tsx`: активный файл выбирается из дельты (включая несколько файлов), `before`/`after` и diff берутся из дельты, конфликт показывается только при отсутствии реконструкции; проверить `npm run typecheck`.
- [x] 4.2 Обновить счётчики и переходы истории файлов и сессии под изменения из дельт; проверить на демо-сессии и прогнать `npm run test:e2e`.
- [x] 4.3 Добавить в демо-сессию синтетические `fsDeltas`: изменение существующего файла без `read`, изменение через `bash`, несколько файлов в шаге и удаление; покрыть e2e-сценариями истории и навигации и прогнать `npm run test:e2e`.
- [x] 4.4 Проверить анимацию печати для `write`/`edit` из дельты и мгновенное появление изменений от `bash`; добавить e2e-проверку и прогнать `npm run test:e2e`.
- [x] 4.5 Обработать удаление файла в дереве и выборе активного файла, чтобы удалённый путь исчезал и не оставался выбранным; покрыть e2e-сценарием и прогнать `npm run test:e2e`.
- [x] 4.6 Проверить, что сессии без реконструкции (демо без дельт, Claude, универсальный JSON) работают по-старому; прогнать `npm run test:e2e`.

## 5. Документация

- [x] 5.1 Обновить README: статус, архитектура, требования к git, ограничения снапшотов, fallback и место для будущих Codex/Claude; проверить, что описанные команды запускаются как написано.
- [x] 5.2 Обновить GLOSSARY терминами «реконструированная дельта ФС», «провайдер снапшотов» и «fallback без снапшотов»; проверить согласованность с README и спеками.

## 6. Интеграционная проверка

- [x] 6.1 Прогнать `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e` и `cargo test --manifest-path src-tauri/Cargo.toml`; убедиться, что все проверки зелёные.

## Workflow follow-up

- Archive the change after review.
- Verify the archived specs appear under `openspec/specs/fs-reconstruction/spec.md` and the updated `openspec/specs/file-history/spec.md`.
