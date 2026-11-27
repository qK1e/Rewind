# Tasks

## 1. Чистая подготовка сессии

- [x] 1.1 Создать `src/core/pipeline/protocol.ts` с `PrepareRequest` (`text` / `opencode` / `session`) и `PrepareResponse`, и `src/core/pipeline/prepareSession.ts` с `prepareSession`, перенеся в неё выбор адаптера, построение дельт и `buildReplay` из `sessionLoader.ts` и `usePlayer.ts`. Проверка: `npm run typecheck` зелёный.
- [x] 1.2 Добавить `src/core/__tests__/prepareSession.test.ts`: `kind: 'text'` для Codex и Claude даёт ожидаемые события, количество шагов и итоговое состояние файлов на существующих фикстурах; `kind: 'opencode'` строит сессию с переданными дельтами; повторная подготовка одного лога даёт идентичные шаги и итоговое состояние. Проверка: `npm test` зелёный.

## 2. Worker и клиент

- [x] 2.1 Создать `src/core/pipeline/session-pipeline.worker.ts`, принимающий `PrepareRequest` и отвечающий `PrepareResponse` через `prepareSession`; подключить `new Worker(new URL(...), { type: 'module' })` в `vite.config.ts`/`tsconfig` при необходимости. Проверка: `npm run build` зелёный, worker попадает в сборку отдельным файлом.
- [x] 2.2 Создать `src/core/pipeline/client.ts`: `prepare(request, signal)` с `requestId`, завершением прежнего worker'а при новой загрузке, отклонением `AbortError` при отмене и синхронным fallback, если `Worker` недоступен или конструктор бросил исключение. Проверка: `npm run typecheck` зелёный.
- [x] 2.3 Добавить `src/core/__tests__/pipelineClient.test.ts` с поддельным worker'ом: успешный ответ, ответ устаревшего запроса не применяется, отмена отклоняет промис и завершает worker, отсутствие `Worker` даёт тот же результат через fallback. Проверка: `npm test` зелёный.

## 3. Интеграция в приложение

- [x] 3.1 В `src/hooks/usePlayer.ts` заменить построение `Replay` на приём готового `{ session, replay }` в `loadSession`; обновить вызовы в `src/App.tsx` и тестах плеера. Проверка: `npm run typecheck` и `npm test` зелёные.
- [x] 3.2 В `src/App.tsx` перевести `load` на `prepare`, хранить `AbortController` в `useRef` и отменять предыдущую загрузку; сохранить состояние `loading` и существующий вывод ошибок. Проверка: открытие демо и локальной сессии работает, ошибка загрузки показывает прежнее сообщение.
- [x] 3.3 В `src/core/sessionLoader.ts` оставить только получение данных через `invoke` (текст, сырой объект opencode, дельты снапшотов) и передачу их в `prepareSession`; экспортируемые функции загрузки сохраняют прежние имена и результат. Проверка: `npm test` — существующие тесты `sessionLoader` зелёные.

## 4. Отзывчивость и документация

- [x] 4.1 Добавить синтетическую большую сессию `?demo=big` (несколько тысяч шагов, генерируется без тяжёлых фикстур) для проверки фоновой подготовки. Проверка: демо открывается, таймлайн проигрывается.
- [x] 4.2 Добавить `e2e/large-session-load.spec.ts`: во время подготовки `?demo=big` счётчик кадров `requestAnimationFrame` продолжает расти, индикатор загрузки появляется и исчезает, по завершении показывается сессия. Проверка: `npm run test:e2e` зелёный.
- [x] 4.3 Обновить README: описать фоновую подготовку, fallback и снять ограничение «весь JSON парсится в main thread». Проверка: README не противоречит `openspec/specs/session-loading/spec.md`.
- [x] 4.4 Прогнать `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`. Проверка: всё зелёное.

## Workflow follow-up

- Archive the change after review.
- Verify that `openspec/specs/session-loading/spec.md` is created from the delta.
