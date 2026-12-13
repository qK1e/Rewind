# Tasks

## 1. Модель и источники

- [ ] 1.1 `src/core/model.ts`: добавить `SessionMeta.models?: SessionModel[]` и чтение `asSessionModels`; покрыть unit-тестом; проверить `npm run typecheck`.
- [ ] 1.2 opencode: собирать все различные модели из ассистентских сообщений (`data.model`) в порядке первого использования; `model` — последняя; `models` — при двух и более; покрыть тестами (несколько моделей, повтор, одна модель, нет модели).
- [ ] 1.3 Codex: собирать все различные модели из `turn_context.model` (провайдер из `session_meta.model_provider`); покрыть тестами.
- [ ] 1.4 generic: читать `models` обратно при импорте; проверить round-trip `session.v1`.

## 2. UI

- [ ] 2.1 `src/lib/sessionList.ts`: `sessionModelLabel` для одной и нескольких моделей (цепочка ` → `, сокращение до трёх с `+N`) и подсказка с полным списком; покрыть unit-тестами.
- [ ] 2.2 `src/App.tsx`: показ подписи и подсказки модели в шапке; `src/App.css`: перенос длинной цепочки без переполнения.

## 3. Проверки и релиз

- [ ] 3.1 `npx openspec validate 2026-12-14-multi-model-sessions --strict` — valid.
- [ ] 3.2 `npm run check`, `npm run build`, `npm run test:e2e`; Rust не затронут, `cargo test` — по желанию.
- [ ] 3.3 Запись в `CHANGELOG.md` `[Unreleased]` (Changed: показ нескольких моделей сессии) и коммит.
