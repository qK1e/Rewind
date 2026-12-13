# Tasks

## 1. Спецификация

- [x] 1.1 Обновить `specs/session-sharing/spec.md`: действие публикации и диалог с кнопкой «Опубликовать» отсутствуют в просмотре по ссылке при любом состоянии. Проверка: `openspec validate 2026-12-13-hide-publish-in-viewer --strict`.
- [x] 1.2 Обновить `specs/shared-session-viewer/spec.md`: в просмотре недоступны публикация, диалог публикации и экспорт во всех состояниях (загрузка, готовая сессия, сетевая ошибка, истёкшая или ненайденная ссылка, сессия с заметками).

## 2. Реализация

- [x] 2.1 `src/components/ShareSessionButton.tsx`: добавить проп `readOnly` и не рендерить кнопку «Поделиться» и диалог публикации в режиме просмотра.
- [x] 2.2 `src/components/ShareDialog.tsx`: добавить проп `readOnly` и не рендерить диалог с кнопкой «Опубликовать» в режиме просмотра.
- [x] 2.3 `src/App.tsx`: передавать `readOnly={shareMode}` в `ShareSessionButton`; убедиться, что в просмотре нет других точек входа в публикацию и экспорт.

## 3. Тесты

- [x] 3.1 `src/components/ShareSessionButton.test.tsx`: в режиме только для чтения нет кнопки «Поделиться» и диалога.
- [x] 3.2 `src/components/ShareDialog.test.tsx`: в режиме только для чтения нет диалога и кнопки «Опубликовать».
- [x] 3.3 `src/App.viewer.test.tsx`: во всех состояниях просмотра (загрузка, готовая сессия, сетевая ошибка, истёкшая/ненайденная ссылка, сессия с заметками) нет `share-session`, `share-dialog`, `share-publish` и `export-session`.
- [x] 3.4 `e2e/share-session.spec.ts`: открытие ссылки не показывает публикацию и диалог публикации, включая состояния отозванной и истёкшей ссылки.

## 4. Документация

- [x] 4.1 Добавить запись в `CHANGELOG.md` в `[Unreleased]` → `Fixed`.

## 5. Проверки

- [x] 5.1 Запустить `npm run check`, `npm run build`, `npm run test:e2e` и `openspec validate 2026-12-13-hide-publish-in-viewer --strict`.
