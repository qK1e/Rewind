# Tasks

## 1. Чтение сессий Codex в Rust

- [x] 1.1 Добавить `src-tauri/src/codex.rs` с поиском rollout-файлов в `~/.codex/sessions` (рекурсивно, с учётом `REVIEWVIEWER_CODEX_HOME`) и командой `codex_list_sessions`, возвращающей `id`, `path`, `title`, `directory`, `createdAt`, `updatedAt`; проверить `cargo test --manifest-path src-tauri/Cargo.toml` на тесте с временным каталогом.
- [x] 1.2 Читать заголовок из первого неслужебного пользовательского сообщения и брать `updatedAt` из времени изменения файла; проверить тестом, что сессия без пользовательских сообщений получает fallback-заголовок и не ломает список.
- [x] 1.3 Зарегистрировать команду в `src-tauri/src/lib.rs` и убедиться, что `cargo test --manifest-path src-tauri/Cargo.toml` и `cargo clippy` (если используется в проекте) проходят.
- [x] 1.4 Зафиксировать в `README.md` (раздел Desktop и Rust) новые команды и переменную `REVIEWVIEWER_CODEX_HOME`.

## 2. Адаптер rollout → session.v1

- [x] 2.1 Реализовать `src/core/adapters/codex.ts`: разбор записей `session_meta`, `response_item` (`message`, `reasoning`, `function_call`, `function_call_output`, `custom_tool_call`, `custom_tool_call_output`) и привязку вывода по `call_id`; проверить unit-тестом на фикстуре с полным набором записей.
- [x] 2.2 Отфильтровать developer-сообщения и служебные user-сообщения (`<permissions instructions>`, `# AGENTS.md instructions`, `<environment_context`, `<user_instructions>`) и не дублировать события из `event_msg`; проверить тестом, что такой фикстурный rollout даёт ровно одно пользовательское сообщение.
- [x] 2.3 Отображать `shell_command` как `bash` с командой и рабочей директорией, а `apply_patch` — как tool `other` с исходным патчем; проверить тестом на привязку вывода и рабочей директории.
- [x] 2.4 Добавить `codex` в `SessionSource` и обновить обработку неизвестных/пустых reasoning; проверить `npm run typecheck`.

## 3. Best-effort реконструкция по патчам

- [x] 3.1 Реализовать разбор формата `*** Begin Patch` (`Add File`, `Update File`, `Delete File`, `Move to`, хунки `@@`) и применение к `Map<path, content>`; проверить unit-тестами на создание, правку и удаление файла.
- [x] 3.2 Формировать `FsDelta` с `eventId` tool-события для шагов, где базовое содержимое известно, и не создавать дельту при неизвестном базовом содержимом; проверить тестом на цепочку «создан → изменён» и на правку файла до сессии.
- [x] 3.3 Заполнять `ToolEvent.patch` агрегированным unified diff из `patch_apply_end` и статус по `success`; проверить тестом на успешный и неуспешный `patch_apply_end`.
- [x] 3.4 Вызывать провайдер при загрузке Codex-сессии в `src/core/sessionLoader.ts` и покрыть тестом `sessionLoader.test.ts`, что `session.fsDeltas` появляется только при реконструируемых изменениях.

## 4. Интеграция в UI и документация

- [x] 4.1 Добавить `listCodexSessions`/`loadCodexSession` в `src/core/sessionLoader.ts`, объединить источники составным ключом `source:id`; проверить unit-тестом преобразование ключа.
- [x] 4.2 Обновить `SessionPicker` и `App.tsx`: группировка сессий по источнику, загрузка Codex-сессии по пути, отображение источника в метаданных; проверить вручную `npm run tauri dev` на реальной сессии из `~/.codex/sessions`.
- [x] 4.3 Обновить `README.md`: статус, «Что сделано», архитектура, ограничения Codex-реконструкции и пункт плана; проверить, что описанные команды совпадают с `package.json`.
- [x] 4.4 Прогнать `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e`, `cargo test --manifest-path src-tauri/Cargo.toml` и зафиксировать зелёный результат.
- [x] 4.5 Показывать файлы из `patch_apply_end` в дереве с пометкой «патч», автоматически открывать их unified diff и учитывать патч-шаги в навигации по изменениям; проверить unit-тестом навигации и e2e-прогоном.

## Workflow follow-up

- Архивировать изменение после проверки в приложении на реальной Codex-сессии.
