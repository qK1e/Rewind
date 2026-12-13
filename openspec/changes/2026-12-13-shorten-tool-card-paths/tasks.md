# Tasks

## Модель и помощник путей

- [x] Экспортировать `isAbsolutePath` и `collectSessionPaths` из `src/core/export/sessionExport.ts` без изменения поведения.
- [x] Создать `src/lib/toolPaths.ts`: `detectWorkspace`, `shortenToolPath`, ключ и чтение/запись `localStorage`.
- [x] Создать `src/hooks/useShortenToolPaths.ts` по шаблону `useFavorites`.

## Отображение

- [x] Расширить `ToolInfo` в `src/lib/toolInfo.ts` флагами `targetPath`/`detailPath` для путевых целей.
- [x] Применять сокращение в `BlockContent` к цели и detail, оставляя полный путь в `title`.
- [x] Передавать рабочее пространство и флаг сокращения через `App` → `ChatPanel` → `ChatRow`/`BlockFocusModal` → `BlockContent`.
- [x] Добавить переключатель «Пути» в шапку приложения (`App`) с `aria-pressed` и `data-testid`.

## Тесты

- [x] Unit-тесты `src/lib/__tests__/toolPaths.test.ts`: детект рабочего пространства, сокращение, хранение переключателя.
- [x] Компонентный тест `src/components/BlockContent.test.tsx`: сокращённый путь с полным `title`, полный путь при выключенном сокращении, неизменённая команда `bash`.
- [x] E2E `e2e/shorten-tool-paths.spec.ts`: сокращение, выключение и сохранение выбора после перезагрузки.

## Документация и проверки

- [x] Обновить `CHANGELOG.md` в секции `[Unreleased]`.
- [x] Запустить `npm run check`, `npm run build`, `npm run test:e2e` и `npx openspec validate 2026-12-13-shorten-tool-card-paths --strict`.
