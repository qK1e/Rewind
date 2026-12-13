# Tasks

## 1. Закрытие только кнопкой

- [x] 1.1 В `BlockFocusModal` убрать закрытие по клику на затемнённый фон и по клавише `Esc`, сохранив удержание фокуса и навигацию; проверить `npm run typecheck`.
- [x] 1.2 Обновить `BlockFocusModal.test.tsx`: закрытие кнопкой работает, `Esc` и клик вне окна окно не закрывают; проверить `npm test`.

## 2. Тесты и документация

- [x] 2.1 Обновить e2e, закрывавшие окно через `Esc` (`block-focus-modal`, `block-expand-click`, `dialogue-jump`, `retrospective-timeline`), на кнопку «Закрыть».
- [x] 2.2 Добавить e2e-проверку, что клик вне окна и `Esc` не закрывают увеличенное окно.
- [x] 2.3 Прогнать `npm run check`, `npm run build` и `npm run test:e2e`.
- [x] 2.4 Добавить запись в `CHANGELOG.md` в секцию `[Unreleased]` по-русски.
