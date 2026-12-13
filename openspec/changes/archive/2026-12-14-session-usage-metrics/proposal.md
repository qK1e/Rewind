# Proposal

## Why

Research в change `2026-12-13-extract-session-model-and-tokens` показал, что модель сессии уже извлекается и показывается, но расход токенов, стоимость и длительность не используются, хотя доступны достоверно: opencode v2 хранит полный итог в `session_v2` и стоимость каждого хода в `session_message.data.cost`, а Codex может сообщать usage в `event_msg.token_count`. Пользователю нужен итог по сессии и пер-ходовая стоимость там, где источник её даёт.

## What Changes

- Ввести необязательный `SessionUsage` (вход/выход/reasoning/кэш чтение-запись и стоимость) в `Session` и в события, обратно совместимо с `session.v1`.
- opencode v2: брать итог сессии из `session_v2` (`tokens_*`, `cost`), а стоимость и токены хода — из `session_message.data` и прикладывать к последнему событию ассистентского сообщения.
- Codex: читать `event_msg.token_count` (`info.total_token_usage`) **только если запись присутствует**; иначе usage отсутствует.
- Длительность: opencode — размах событий сессии (`time_busy` — метка времени, не используется); Codex — сумма `task_complete.duration_ms`.
- UI: строка метрик в шапке (токены, стоимость без валюты, длительность, число шагов и вызовов инструментов) и компактная пометка стоимости хода у блока. Отсутствующие значения SHALL NOT подставляться.
- Сохранять `usage` и `durationMs` при санитизации, экспорте и повторном импорте `session.v1`.
- Claude Code и opencode v1 остаются вне области: формат не подтверждён данными (см. `2026-12-13-extract-session-model-and-tokens/tasks.md`).

## Capabilities

### New Capabilities

- `session-insights`: извлечение и показ аналитической информации о сессии — модель, расход токенов и другие полезные метрики.

### Modified Capabilities

- `opencode-sessions`, `codex-sessions`, `session-loading`, `session-export` — чтение расхода из источников и перенос в нормализованную сессию.

## Impact

- `src-tauri/src/opencode.rs` — отдавать `tokens_*`, `cost`, `time_busy` из `session_v2` в `SessionDetail`.
- `src/core/model.ts` — `SessionUsage`, `EventBase.usage`, `SessionMeta.usage`/`durationMs`.
- `src/core/adapters/opencode.ts` — итог сессии и пер-ходовая стоимость.
- `src/core/adapters/codex.ts` — `token_count` и длительность задач.
- `src/core/adapters/generic.ts` — обратный импорт `usage`.
- `src/lib/sessionMetrics.ts`, `src/components/BlockContent.tsx`, `src/App.tsx` — форматирование и показ.
- `src/core/export/sessionExport.ts` — сохраняет `usage`/`durationMs` как есть.
- Результат: видимый расход сессии и стоимость ходов для подтверждённых источников.
