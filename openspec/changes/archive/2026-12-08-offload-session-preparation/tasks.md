# Tasks

## 1. Аудит фактического пути подготовки

- [x] 1.1 Проследить путь `App.load` → `PrepareRequest` → `session-pipeline.worker` → `prepareSession` → `buildReplay` и подтвердить, что разбор текста, построение `Session`, дельт и replay идут в worker'е. Проверка: чтение `src/App.tsx`, `src/core/pipeline/*`, `src/core/sessionLoader.ts`.
- [x] 1.2 Найти синхронные участки в главном потоке: прямые вызовы `prepareSession` в публичных загрузчиках и полный `split(/\r?\n/)` при поиске заголовка Codex. Проверка: `rg "prepareSession|split\\(/\\\\r\\?\\\\n/" src`.
- [x] 1.3 Проверить, что адаптеры и `buildReplay` не обращаются к DOM и не зависят от Tauri. Проверка: `rg "document|window|navigator|localStorage|invoke" src/core/adapters src/core/engine src/core/pipeline`.

## 2. OpenSpec-артефакты

- [x] 2.1 Добавить delta-спеку `specs/session-loading/spec.md`: MODIFIED для подготовки вне потока, отмены, fallback и детерминизма; ADDED для проверки отзывчивости на большой сессии. Проверка: `openspec validate offload-session-preparation --strict`.
- [x] 2.2 Описать в `design.md` фактический путь, границу worker'а, structured clone, замеры, стратегию отмены и fallback. Проверка: ревью документа.
- [x] 2.3 Зафиксировать шаги реализации в `tasks.md`. Проверка: все пункты отражают реальные изменения.

## 3. Реализация

- [x] 3.1 Перевести `loadOpencodeSession`, `loadSessionFromPath`, `loadClaudeSession` и `loadCodexSession` на общий клиент `prepare()`. Проверка: unit-тесты `sessionLoader`, `pipelineClient`.
- [x] 3.2 Переписать `codexThreadId` на ленивое чтение строк без массива всех строк. Проверка: unit-тесты Codex-сессий и субагентов.
- [x] 3.3 Сохранить отмену устаревшей подготовки и синхронный fallback без изменения протокола. Проверка: `pipelineClient.test.ts`.
- [x] 3.4 Не менять `session.v1`, `fsDeltas` и результаты `buildReplay`. Проверка: `prepareSession.test.ts`, `replay.test.ts`.

## 4. Документация и changelog

- [x] 4.1 Уточнить в README, что разбор источника, построение сессии, реконструкция изменений и `buildReplay` идут в module worker'е, а в главном потоке остаются Tauri-вызовы и DOM. Проверка: ревью раздела «Большие сессии» и «Ограничения».
- [x] 4.2 Убрать двусмысленность устаревшего ограничения про огромные сессии. Проверка: поиск старых формулировок в README.
- [x] 4.3 Добавить запись в `CHANGELOG.md` → `[Unreleased]` → `Fixed`. Проверка: `npm run release:check` не требуется до релиза, запись на русском.

## 5. Проверка отзывчивости

- [x] 5.1 Расширить e2e `large-session-load.spec.ts`: записывать созданные worker'ы, проверять наличие `session-pipeline.worker`, считать кадры и максимальный разрыв при видимом индикаторе загрузки. Проверка: `npm run test:e2e -- e2e/large-session-load.spec.ts`.
- [x] 5.2 Убедиться, что тест падает при синхронной подготовке: отсутствие worker'а ломает проверку. Проверка: логика проверки `stats.workers`.

## 6. Финальные проверки

- [x] 6.1 `npm run check` — typecheck, lint, unit-тесты.
- [x] 6.2 `npm run build` — production-сборка с module worker.
- [x] 6.3 `npm run test:e2e` — весь Playwright-набор на системном Edge, включая `?demo=big`.
- [x] 6.4 `openspec validate offload-session-preparation --strict`.
- [x] 6.5 Закоммитить изменения в текущую ветку worktree.
