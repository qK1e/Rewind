# Tasks

## 1. Прокрутка при ретро-перемотке

- [x] 1.1 В `src/App.tsx` обернуть `player.seekRetro` в обработчик, который после перемотки увеличивает `stepJumpToken`, и передать его в `TransportBar.onRetroSeek`; проверить `npm run typecheck`, что типы пропсов не изменились
- [x] 1.2 В `src/components/ChatPanel.tsx` в эффекте `stepJumpToken` сбрасывать `stickRef` и `outputStickRef` перед показом строки, а после прокрутки выставлять `stickRef` по `isNearBottom(scroll)`; проверить, что переход к последнему шагу по-прежнему оставляет панель у нижней границы
- [x] 1.3 Убедиться, что запасной путь через `rowOffset` для несмонтированной строки также отключает автоследование; проверить в виртуализированной демо-сессии с прокруткой к раннему шагу

## 2. Регрессия и проверка

- [x] 2.1 Добавить в `e2e/retrospective-timeline.spec.ts` сценарий: перемотка текущего ползунка в конец, затем ретроспективного — к раннему сообщению; проверить, что активный блок пересекается с областью `chat-scroll`, а `scrollTop` не у нижней границы
- [x] 2.2 Добавить проверку перехода к последнему шагу: панель остаётся у нижней границы и продолжает следовать за контентом; запустить `npx playwright test e2e/retrospective-timeline.spec.ts`
- [x] 2.3 Прогнать существующие регрессии прокрутки `npx playwright test e2e/chat-scroll.spec.ts e2e/dialogue-jump.spec.ts e2e/large-session-rendering.spec.ts` и убедиться, что они проходят
- [x] 2.4 Прогнать `npm run check` и убедиться, что typecheck, lint и unit-тесты проходят

## Workflow follow-up

- Заархивировать change после проверки и обновления основной спеки `dialogue-scrolling`.
