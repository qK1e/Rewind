# Tasks

## 1. Выбор соседнего шага

- [x] 1.1 Добавить в `src/core/engine/replay.ts` чистую функцию `adjacentStepIndex(steps, activeIndex, direction)`: `direction: -1 | 1`, возвращает соседний индекс в границах массива, `0` при переходе вперёд из `-1` и `null` на границе. Проверка: `npm run typecheck` проходит.
- [x] 1.2 Добавить unit-тесты в `src/core/__tests__/replay.test.ts`: переход вперёд/назад из середины, из `-1`, с первого шага назад и с последнего вперёд. Проверка: `npx vitest run src/core/__tests__/replay.test.ts` проходит.

## 2. Кнопки и счётчик шагов

- [x] 2.1 Расширить `TransportBar` пропсами `stepPosition`, `canPrevStep`, `canNextStep`, `onPrevStep`, `onNextStep` и добавить группу «шаг» с кнопками ‹ ›, счётчиком `N/M`/`–/–`, `title` и `aria-keyshortcuts` (`←`/`→`). Проверка: `npm run typecheck` проходит.
- [x] 2.2 В `App.tsx` вычислить `stepPosition` и соседние шаги через `adjacentStepIndex`, добавить `jumpToStep` на основе `pause()` + `seek(step.startMs)` и передать значения в `TransportBar`. Проверка: переход кнопками останавливает воспроизведение и ставит таймлайн на начало шага в e2e из 2.3.
- [x] 2.3 Добавить `e2e/timeline-navigation.spec.ts` (или расширить существующий e2e) для кнопок и счётчика: переход вперёд/назад, состояние `N/M`, недоступность кнопок на границах и при незагруженной сессии. Проверка: `npm run test:e2e -- timeline-navigation` проходит.
- [x] 2.4 При необходимости добавить стили счётчика/группы шагов в `src/App.css`, переиспользуя `nav-button`, `change-counter` и `icon-button`. Проверка: визуально группа помещается в `TransportBar` при ширине 1200px, e2e из 2.3 проходит.

## 3. Горячие клавиши

- [x] 3.1 Добавить в `App.tsx` `keydown`-обработчик на `window`: `space` → `toggle`, `←`/`→` → переход по шагам, `preventDefault` для обработанных клавиш; активный индекс читать из ref, зависимости эффекта — `replay`, `pause`, `seek`, `toggle`. Проверка: `npm run typecheck` проходит.
- [x] 3.2 Игнорировать события с `Ctrl`/`Alt`/`Meta` и события внутри `input`, `textarea`, `select`, `[contenteditable="true"]`, `.cm-editor`. Проверка: e2e из 3.3 подтверждает, что ввод/редактор и таймлайн не перехватываются.
- [x] 3.3 Расширить `e2e/timeline-navigation.spec.ts`: `space` запускает и ставит на паузу, стрелки переключают шаги, `space` на сфокусированной кнопке переключает воспроизведение один раз, клавиши не срабатывают при фокусе на таймлайне и в редакторе кода. Проверка: `npm run test:e2e -- timeline-navigation` проходит.
- [x] 3.4 Обновить `README.md`: описать навигацию по шагам и горячие клавиши в разделе UI и убрать выполненный пункт из «Ближайшее» в плане. Проверка: README не противоречит `GLOSSARY.md` и фактическому поведению.

## 4. Интеграционная проверка

- [x] 4.1 Прогнать `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e` и убедиться, что всё зелёное.

## Workflow follow-up

- Archive the change after review.
- Verify the archived spec appears under `openspec/specs/timeline-navigation/spec.md`.
