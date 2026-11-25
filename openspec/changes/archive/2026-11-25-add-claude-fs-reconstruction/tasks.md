# Tasks

## 1. Tool-форма MultiEdit

- [x] 1.1 Добавить в `ToolCall` вариант `multi_edit` с путём и массивом правок, обновить `eventText` и проверить `npm run typecheck`.
- [x] 1.2 Научить `mapTool` разбирать `MultiEdit` (`file_path`, `edits[]` с `old_string`/`new_string`/`replace_all`) и `generic.ts` читать `multi_edit` из `session.v1`; проверить unit-тестами маппинга и импорта.
- [x] 1.3 Реализовать в `VirtualFs.apply` последовательное применение правок `multi_edit` с атомарным результатом: при неудачной замене файл не меняется и возвращается конфликт; проверить unit-тестами успеха, частичного отказа и конфликта.
- [x] 1.4 Обновить `describeTool` для `multi_edit` (путь и число правок) и добавить термин в `GLOSSARY.md`; проверить `npm run typecheck` и наличие термина.

## 2. Структурированные результаты и засев из Read

- [x] 2.1 Экспортировать `parseClaudeRecords` и реализовать `collectClaudeToolResults`: объект `toolUseResult` привязывается к `tool_use_id` только при единственном успешном `tool_result`; проверить unit-тестами одиночного результата, нескольких результатов и строкового `toolUseResult`.
- [x] 2.2 Добавить пост-проход `buildClaudeSession`, который засевает `read_file.content` только при полном чтении (`startLine <= 1`, покрытие до `totalLines`, без `truncatedByTokenCap`) и успешном статусе; проверить unit-тестами полного, частичного и обрезанного чтения.
- [x] 2.3 Обновить README: убрать ограничение «контент read не используется» и описать засев из полного `Read`; проверить, что README не противоречит поведению и тестам.

## 3. Провайдер реконструкции

- [x] 3.1 Создать `claudeDeltas.ts` с `buildClaudeDeltas`: `Write` и `Edit`, содержимое до из `originalFile` или накопленного состояния, цепочки правок, пропуск ошибок; проверить unit-тестами create/modify, правку файла без чтения и цепочку из нескольких шагов.
- [x] 3.2 Добавить `MultiEdit` в провайдер (последовательное применение, `originalFileContents`/`originalFile`), пропуск `userModified`, отсутствующих результатов и несовпавших замен; проверить unit-тестами.
- [x] 3.3 Добавить интеграционный unit-тест: транскрипт → `buildClaudeSession` → `buildClaudeDeltas` → `buildReplay` → `filesAt`; проверить точное итоговое содержимое, отсутствие конфликтов и попадание шагов в навигацию изменений.
- [x] 3.4 Подключить дельты в `loadSessionFromPath` для `source === 'claude'` (один разбор записей, непустой `fsDeltas`) и проверить `sessionLoader` unit-тестом с моком `invoke`.
- [x] 3.5 Обновить README: поток данных, архитектура, «Что сделано» и «Известные ограничения» для Claude; проверить, что описание совпадает с реализованным поведением.

## 4. Демо-сессия Claude

- [x] 4.1 Создать `src/core/demo/claudeDemo.ts` из реалистичных записей (полный `Read`, `Edit` существующего файла, `MultiEdit`, `Write`, `Bash`) и собрать сессию через production-адаптер и дельты; проверить unit-тестом, что в демо нет конфликтов и есть все виды изменений.
- [x] 4.2 Подключить `?demo=claude` в `App.tsx` и отдельную кнопку «Демо Claude Code» на онбординге; проверить `npm run typecheck` и загрузку демо в браузере.
- [x] 4.3 Добавить e2e-сценарий: демо Claude показывает diff и режимы «До/После» для `Edit`/`MultiEdit`, новый файл после `Write`, отсутствие конфликтов; проверить `npm run test:e2e`.
- [x] 4.4 Добавить демо Claude в README; проверить, что описаны оба демо-режима.

## 5. Интеграционная проверка

- [x] 5.1 Прогнать `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` и устранить все ошибки и предупреждения.
- [x] 5.2 Прогнать полный `npm run test:e2e` и `cargo test --manifest-path src-tauri/Cargo.toml` (Rust не менялся, регрессий быть не должно).
- [x] 5.3 Проверить `openspec validate add-claude-fs-reconstruction --strict` и убедиться, что все сценарии имеют WHEN/THEN.

## Workflow follow-up

- Заархивировать change после ревью и успешного слияния ветки.
- Отдельно заархивировать завершённый change `improve-playback-speed`, если он ещё не заархивирован.
