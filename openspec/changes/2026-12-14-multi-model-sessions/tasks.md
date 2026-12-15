# Tasks

## 1. Модель и источники

- [x] 1.1 `src/core/model.ts`: добавить `SessionMeta.models?: SessionModel[]`, `SessionMeta.modelSwitches?: SessionModelSwitch[]` и чтение `asSessionModels`/`asSessionModelSwitches`; покрыть unit-тестом; проверить `npm run typecheck`.
- [x] 1.2 opencode: собирать все различные модели из ассистентских сообщений (`data.model`) в порядке первого использования; `model` — последняя; `models` — при двух и более; `modelSwitches` — позиции смен после исходной модели; покрыть тестами (несколько моделей, повтор, одна модель, нет модели).
- [x] 1.3 Codex: собирать все различные модели из `turn_context.model` (провайдер из `session_meta.model_provider`) и позиции смен; покрыть тестами.
- [x] 1.4 generic: читать `models` и `modelSwitches` обратно при импорте; проверить round-trip `session.v1`.

## 2. UI

- [x] 2.1 `src/lib/sessionList.ts`: `sessionModelLabel` для одной и нескольких моделей (цепочка ` → `, сокращение до трёх с `+N`) и подсказка с полным списком; покрыть unit-тестами.
- [x] 2.2 `src/App.tsx`: показ подписи и подсказки модели в шапке; `src/App.css`: перенос длинной цепочки без переполнения.
- [x] 2.3 `src/App.tsx`: сопоставить `modelSwitches` со шагами replay по времени и передать в ленту.
- [x] 2.4 `src/components/ChatPanel.tsx`, `src/components/ChatRow.tsx`, `src/App.css`: компактная метка-строка `→ id` перед шагом; метка не шаг (без навигации, поиска и заметок).
- [x] 2.5 `e2e/model-switch.spec.ts`: e2e на метку — импорт `session.v1` и публикация по ссылке (web-просмотр).
- [x] 2.6 Метка исходной модели в начале ленты и метки моделей в режиме «Только правки».
- [x] 2.7 `src/lib/modelSegments.ts`: разбивка шагов по моделям (шаги, вызовы, длительность, расход) + unit-тесты.
- [x] 2.8 `src/components/ModelsDialog.tsx` и кнопка «Модели» в шапке: обзор с переходом к первому шагу модели.
- [x] 2.9 `e2e/model-switch.spec.ts`: метка старта, режим «Только правки», диалог «Модели».

## 3. Проверки и релиз

- [x] 3.1 `npx openspec validate 2026-12-14-multi-model-sessions --strict` — valid.
- [x] 3.2 `npm run check`, `npm run build`, `npm run test:e2e`; Rust не затронут, `cargo test` — по желанию.
- [x] 3.3 Запись в `CHANGELOG.md` `[Unreleased]` (модели сессии: цепочка в шапке и метка переключения в ленте) и коммит.
