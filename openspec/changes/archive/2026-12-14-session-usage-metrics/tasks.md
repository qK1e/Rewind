# Tasks

## 1. Модель и Rust

- [x] 1.1 Добавить `SessionUsage`, `EventBase.usage`, `SessionMeta.usage`/`durationMs` и чтение `usage` в `src/core/model.ts` (`asSessionUsage`); проверить `npm run typecheck`.
- [x] 1.2 В `src-tauri/src/opencode.rs` отдавать из `session_v2` колонки `tokens_*`, `cost` в `SessionDetail` (только для v2, опционально, через `pragma table_info`); расширить фикстуру и тест; проверить `cargo test --manifest-path src-tauri/Cargo.toml`.

## 2. Источники

- [x] 2.1 opencode: итог сессии из `session_v2`, пер-ходовая стоимость на последнем событии хода, длительность как размах событий (`time_busy` — метка времени, не используется); покрыть тестами.
- [x] 2.2 Codex: `event_msg.token_count` → `Session.usage` (только при наличии) и длительность из `task_complete.duration_ms`; покрыть тестами.
- [x] 2.3 generic: импорт `usage` и пер-ходового `usage`; проверить round-trip `session.v1`.

## 3. UI

- [x] 3.1 `src/lib/sessionMetrics.ts`: форматирование токенов, стоимости, длительности и строки метрик; покрыть unit-тестами.
- [x] 3.2 Строка метрик в шапке (`src/App.tsx`) с числом шагов и вызовов инструментов; скрывать при отсутствии данных.
- [x] 3.3 Пометка стоимости хода в `src/components/BlockContent.tsx`; покрыть тестом.

## 4. Проверки и релиз

- [x] 4.1 `npx openspec validate 2026-12-14-session-usage-metrics --strict` — valid.
- [x] 4.2 `npm run check` (596 passed, 2 падения в `ShareDialog.test.tsx` пре-существующие), `npm run build`, `npm run test:e2e` (98 passed), `cargo test` (41 passed).
- [x] 4.3 Запись в `CHANGELOG.md` `[Unreleased]` и коммит.

## Вне области (решено)

- Claude Code (`message.model`/`message.usage`) и opencode v1 — не реализуем: доступных сессий/данных нет.
- Модель и метрики в `SessionPicker` и диалоге публикации — не добавляем, показываем только в шапке сессии.
