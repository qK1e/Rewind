# Tasks

## 1. Выбор файла и известность содержимого

- [x] 1.1 Добавить `src/lib/codePanel.ts` с функциями `resolveDisplayPath` и `isContentKnown`
- [x] 1.2 Перевести `src/App.tsx` на `resolveDisplayPath`: fallback только по известным путям, `patchPath` только при доступном патче
- [x] 1.3 Вычислять в `App.tsx` доступность содержимого через `isContentKnown` и передавать её в `FileHistoryControls`

## 2. Состояние недоступного содержимого

- [x] 2.1 В `src/components/CodeViewer.tsx` показывать «Содержимое недоступно для этого файла.» вместо редактора при неизвестном содержимом
- [x] 2.2 Скрывать строку «N строк» при неизвестном содержимом и сохранять режим «только diff»

## 3. Прокрутка

- [x] 3.1 В `src/components/CodeEditor.tsx` сбрасывать позицию прокрутки при смене `path`

## 4. Тесты

- [x] 4.1 Unit-тест `src/lib/codePanel.test.ts` на выбор пути для шага без изменения и на неизвестное содержимое
- [x] 4.2 Компонентный тест `src/components/CodeViewer.test.tsx` для неизвестного содержимого; включить `*.test.tsx` в `vitest.config.ts`
- [x] 4.3 E2E в `e2e/file-history.spec.ts`: Codex-сессия с патчем без реконструкции и сообщением в конце показывает «Файл не выбран», а выбранный патч-путь — «Содержимое недоступно»

## 5. Проверка

- [x] 5.1 Запустить `npm run check` и e2e-тесты `file-history`
- [x] 5.2 Проверить `openspec validate fix-empty-file-editor-state --strict`
