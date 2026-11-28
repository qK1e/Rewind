# Tasks

## 1. Исправление автоследования в панели «Диалог»

- [x] 1.1 В `src/components/ChatPanel.tsx` убрать сброс `stickRef`/`outputStickRef` из эффекта синхронизации ref'ов и вынести его в отдельный `useLayoutEffect` по идентичности `rows`; проверить, что клик по старому блоку после прокрутки вверх не меняет `scrollTop` (ручной сценарий или тест из 1.2)
- [x] 1.2 Добавить e2e-регрессию в `e2e/dialogue-jump.spec.ts`: перемотка к концу, ручной `scrollTop = 0`, клик по видимому старому блоку — позиция прокрутки сохраняется, блок остаётся видимым; проверить `npx playwright test e2e/dialogue-jump.spec.ts`
- [x] 1.3 Добавить e2e-сценарий в `e2e/large-session-rendering.spec.ts`: в длинной сессии с оконным режимом клик по смонтированному старому блоку после прокрутки вверх не уводит панель к последнему шагу; проверить `npx playwright test e2e/large-session-rendering.spec.ts`

## 2. Проверка интеграции

- [x] 2.1 Запустить `npm run check` и убедиться, что typecheck, lint и unit-тесты проходят
- [x] 2.2 Запустить `npx playwright test e2e/chat-scroll.spec.ts e2e/dialogue-jump.spec.ts e2e/large-session-rendering.spec.ts` и убедиться, что автоследование при воспроизведении и навигация по шагам не сломаны

## Workflow follow-up

- Заархивировать change после прохождения проверок и ревью.
