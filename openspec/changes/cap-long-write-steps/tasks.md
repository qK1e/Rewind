# Tasks

## 1. Предел длительности шага записи

- [x] 1.1 Добавить в `TimingOptions` и `DEFAULT_TIMING` поле `writeStepMaxMs: 2400`, признак `isWriteEvent` и ограничение длительности `write_file` в `buildSchedule`. Проверка: `npm run typecheck` зелёный.
- [x] 1.2 Обновить `src/core/__tests__/timing.test.ts`: большой `write_file` упирается в предел, короткая запись сохраняет прежнюю оценку, пропорциональность сохраняется до предела, режим `real` тоже ограничен. Проверка: `npx vitest run src/core/__tests__/timing.test.ts` зелёный.

## 2. Порционная выдача содержимого

- [x] 2.1 В `src/core/engine/typing.ts` добавить `WRITE_CHUNK_THRESHOLD`, `MAX_WRITE_CHUNKS`, `createWriteReveal`, `writeRevealChunk` и `writeRevealContent`: порции детерминированы, начало шага показывает `before`, конец — полный `after`. Проверка: `npm run typecheck` зелёный.
- [x] 2.2 Добавить `src/core/__tests__/typing.test.ts`: короткие вставки не порционируются, план ограничен 60 порциями, границы сохраняют префикс и суффикс, содержимое растёт монотонно. Проверка: `npx vitest run src/core/__tests__/typing.test.ts` зелёный.
- [x] 2.3 В `src/App.tsx` вычислять план через `useMemo`, номер порции из доли и срез содержимого отдельным `useMemo`, чтобы между порциями строка `content` не менялась. Проверка: существующие e2e печати кода и перемотки проходят.
- [x] 2.4 Мемоизировать `CodeEditor` и подсчёт строк в `CodeViewer`, чтобы кадры без новой порции не разбирали файл целиком. Проверка: `npm run build` зелёный.
- [x] 2.5 Добавить демо-сессию `src/core/demo/bigWriteDemoSession.ts` и маршрут `?demo=big-write` для проверки большого файла. Проверка: демо открывается в браузере.
- [x] 2.6 Добавить `e2e/large-write.spec.ts`: середина шага показывает часть файла, конец шага — полное содержимое, начало шага — пустой файл, длительность шага равна пределу. Проверка: `npm run test:e2e` зелёный.

## 3. Документация

- [x] 3.1 Описать delta-спеку `specs/playback-timing/spec.md`, `design.md` и задачи change.
- [x] 3.2 Добавить записи в `CHANGELOG.md` → `[Unreleased]`.

## 4. Проверки

- [x] 4.1 Прогнать `npm run check`, `npm run build`, `npm run test:e2e` и `openspec validate cap-long-write-steps --strict`; убедиться, что всё зелёное.
