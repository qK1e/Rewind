# Tasks

## 1. Исследование источников

- [x] 1.1 Изучить `src/core/model.ts`, адаптеры `src/core/adapters/*` и Rust-слой `src-tauri/src/{opencode,codex}.rs`; зафиксировать доступные поля модели и usage по каждому источнику в `design.md`.
- [x] 1.2 Проверить реальные данные: схему и строки `session_v2`/`session_message` в `~/.local/share/opencode/opencode.db` и записи `session_meta`/`turn_context` в rollout-файле Codex; привести примеры в `design.md`.
- [x] 1.3 Явно разделить «достоверно», «частично/не подтверждено данными» и «недоступно»; оформить сводную таблицу и открытые вопросы.

## 2. Модель сессии (реализовано)

- [x] 2.1 Добавить необязательные `SessionModel` и `model?: SessionModel` в `src/core/model.ts` и чтение `model` при импорте `session.v1` (`asSessionModel`); проверить `npm run typecheck`.
- [x] 2.2 Извлекать модель opencode v2 из `session_message.data.model` последнего ассистентского сообщения (`src/core/adapters/opencode.ts`); покрыть тестом на две модели и на отсутствие модели.
- [x] 2.3 Извлекать модель Codex из `turn_context.model` с провайдером из `session_meta.model_provider` (`src/core/adapters/codex.ts`); покрыть тестом на несколько `turn_context` и на их отсутствие.
- [x] 2.4 Читать `model` в `parseGenericSession` и сохранять при санитизации/экспорте (`src/core/adapters/generic.ts`, `src/core/export/sessionExport.ts`); покрыть тестом round-trip.
- [x] 2.5 Показывать модель в шапке через `sessionModelLabel` (`src/lib/sessionList.ts`, `src/App.tsx`); покрыть тестом подписи.
- [x] 2.6 Запустить `npm run check`, `npm run build`; закоммитить изменение.

## 3. Токены, стоимость и длительность (отложено, требует решения)

- [ ] 3.1 opencode v2: решить, показывать итог из `session_v2` (`tokens_input/output/reasoning/cache_read/cache_write`, `cost`) или сумму по ассистентским сообщениям; определить форму полей и санитизацию при публикации. **Требует решения.**
- [ ] 3.2 opencode v2: решить, включать ли кэш отдельно и как подписывать стоимость (единицы провайдера, не валюта). **Требует решения.**
- [ ] 3.3 Codex: подтвердить формат `event_msg.token_count` (`info.total_token_usage`) на реальном rollout и добавить извлечение, если он присутствует. **Требует решения и данных.**
- [ ] 3.4 Показать длительность (`time_busy` opencode, `task_complete.duration_ms` Codex) и число шагов/вызовов инструментов. **Требует решения по UI.**

## 4. Прочие источники (отложено)

- [ ] 4.1 Claude Code: подтвердить `message.model` и `message.usage` (`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`) на реальном транскрипте и добавить извлечение. **Требует данных.**
- [ ] 4.2 opencode v1: проверить старую схему (`message.data.modelID`/`providerID`/`tokens`/`cost`) на реальной базе и добавить извлечение. **Требует данных.**
- [ ] 4.3 Решить, показывать ли модель в `SessionPicker` и диалоге публикации, а не только в шапке. **Требует решения.**

## Workflow follow-up

- Архив изменения после решения по токенам/стоимости либо выделения их в отдельный change.
