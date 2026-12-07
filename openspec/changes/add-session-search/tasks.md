# Tasks

## 1. OpenSpec

- [x] 1.1 Добавить `specs/session-search/spec.md` с требованиями по областям поиска, выдаче, навигации, подсветке, регистру, точной фразе, throttling и режиму «Только правки». Проверка: `openspec validate add-session-search --strict`.
- [x] 1.2 Описать в `design.md` индекс, ранжирование, версии файлов, throttling и подсветку. Проверка: `openspec validate add-session-search --strict`.

## 2. Модуль поиска

- [x] 2.1 Добавить `src/core/search/sessionSearch.ts`: типы, построение диалогового индекса и версий файлов из `Replay`, компиляцию запроса, поиск, ранжирование, лимит выдачи и подсветку. Проверка: unit-тесты.
- [x] 2.2 Покрыть unit-тестами регистронезависимость, точную фразу, поиск по всем словам, вывод инструментов, версии файлов на шагах, текущее состояние, дедупликацию версий, фильтр режима «Только правки» и ранжирование. Проверка: `npm test`.

## 3. Ленивый индекс и состояние

- [x] 3.1 Добавить `src/hooks/useSessionSearch.ts` с построением индекса в idle-время и `src/hooks/useDebouncedValue.ts` для ограничения частоты запросов. Проверка: `npm run typecheck`.
- [x] 3.2 Интегрировать состояние поиска в `src/App.tsx`: открытие, запрос, точная фраза, подсветка, фильтр фокус-режима, навигация к шагу и файлу. Проверка: typecheck и e2e.

## 4. Интерфейс

- [x] 4.1 Добавить кнопку поиска в `src/components/TransportBar.tsx` и горячую клавишу `Ctrl+F`. Проверка: кнопка доступна при загруженной сессии.
- [x] 4.2 Добавить `src/components/SearchDialog.tsx` со списком результатов, областями «Все/Диалог/Файлы», числом совпадений, фрагментом и режимом точной фразы. Проверка: e2e.
- [x] 4.3 Добавить подсветку совпадений в `BlockContent`/`ChatRow`/`ChatPanel`. Проверка: e2e и unit-тест подсветки.
- [x] 4.4 Добавить подсветку и прокрутку к первому совпадению в `CodeEditor`/`CodeViewer`. Проверка: e2e.
- [x] 4.5 Добавить стили поиска, подсветки и диалога в `src/App.css`. Проверка: `npm run build`.

## 5. E2E и changelog

- [x] 5.1 Добавить `e2e/session-search.spec.ts`: поиск по диалогу, переход и остановка воспроизведения; поиск по файлу и открытие нужной версии; режим «Только правки»; большая сессия. Проверка: `npm run test:e2e`.
- [x] 5.2 Добавить записи в `CHANGELOG.md` → `[Unreleased]` → `Added`. Проверка: записи по-русски.

## 6. Финальная проверка

- [x] 6.1 Прогнать `npm run check`, `npm run build`, `npm run test:e2e`, `openspec validate add-session-search --strict`. Проверка: всё зелёное.
- [x] 6.2 Закоммитить изменение в текущую ветку worktree. Проверка: `git status` чистый.

## Workflow follow-up

- Archive the change after review.
- Verify the archived spec appears under `openspec/specs/session-search/spec.md`.
