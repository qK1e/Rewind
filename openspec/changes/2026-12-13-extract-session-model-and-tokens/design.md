# Design

## Context

Цель изменения — понять, какие аналитические данные о сессии реально присутствуют в каждом источнике, и вынести в модель только подтверждённое. Исследование выполнено по коду репозитория и по данным на машине разработчика: база opencode `~/.local/share/opencode/opencode.db` и rollout-файл Codex `~/.codex/sessions/2026/12/11/rollout-2026-12-11T12-26-31-…jsonl`. Каталога `~/.claude` на машине нет, поэтому формат Claude Code проверен только по коду адаптера.

Общие точки:

- `src/core/model.ts` — формат `session.v1` (`SessionMeta`, `Session`, `SESSION_FORMAT_VERSION = 1`).
- `src/core/adapters/{opencode,codex,claude,generic}.ts` — приведение источников к `Session`.
- `src/core/pipeline/prepareSession.ts` — единственная точка подготовки сессии.
- `src/core/export/sessionExport.ts` и `src/core/share/payload.ts` — санитизация и сериализация `session.v1`.

## Goals / Non-Goals

**Goals:**

- Зафиксировать по каждому источнику, какие поля модели и расхода токенов доступны, с примерами данных.
- Ввести минимальное обратно совместимое поле `model` и извлечь его там, где данные подтверждены.
- Показать модель в шапке сессии.
- Оставить спорное (токены, стоимость, длительность) задачами с явной пометкой.

**Non-Goals:**

- Не менять версию `session.v1` и не ломать чтение старых экспортов.
- Не оценивать и не выдумывать токены/стоимость там, где источник их не даёт.
- Не добавлять показ токенов и стоимости в этом change.
- Не менять Rust-слой: он уже отдаёт нужные поля.

## Разбор по источникам

### opencode (достоверно)

Rust-слой читает v2-схему целиком: `session_v2`, `session_message` и `session_part` (`src-tauri/src/opencode.rs`, `load_v2_session`). Поле `data` каждой строки отдаётся как JSON без потерь (`MessageRow.data`, `PartRow.data`), поэтому все поля доступны на стороне TypeScript.

Схема `session_v2` (реальная база, 12 сессий) содержит:

- `model text`, `agent text`;
- `cost real`, `tokens_input`, `tokens_output`, `tokens_reasoning`, `tokens_cache_read`, `tokens_cache_write` (integer);
- `time_created`, `time_updated`, `time_busy`, `time_idle`;
- `summary_additions`, `summary_deletions`, `summary_files`.

Данные ассистентского сообщения (`session_message.data`, тип `assistant`) содержат модель, агента и полный usage:

```json
{
  "agent": "build",
  "model": { "id": "deepseek/deepseek-v4.1-flash", "providerID": "devhands" },
  "cost": 0.0116152,
  "tokens": { "input": 3, "output": 69, "reasoning": 0, "cache": { "read": 5242, "write": 4158 } },
  "finish": "tool-calls"
}
```

Важные наблюдения:

- Поле `session_v2.model` заполнено редко (5 из 12 сессий) и хранит JSON-строку вида `{"id":"openai/gpt-6-luna","providerID":"openrouter"}`; в остальных сессиях оно `null`. Поэтому модель надёжнее брать из ассистентских сообщений, где она есть у каждого хода.
- `session_message` встречается с типами `assistant`, `user`, `idle`, `synthetic`, `model-switched`, `system`, `compaction`. Тип `model-switched` (`{"time":{…},"model":{…},"previous":{…}}`) фиксирует смену модели внутри сессии.
- `tokens_*` и `cost` в `session_v2` заполнены всегда, даже когда `model` пуст.
- Устаревшая v1-схема (`session`/`message`/`part`) в доступной базе отсутствует; в старой схеме модель и usage лежали в `message.data` (`modelID`, `providerID`, `tokens`, `cost`), но это не проверено на реальных данных.

Адаптер `src/core/adapters/opencode.ts` сейчас читает только события и игнорирует `data.model`, `data.tokens`, `data.cost`.

### Codex (модель — достоверно, usage — не подтверждён)

Rust-слой читает rollout-файлы и отдаёт их текст целиком (`src-tauri/src/codex.rs`), разбор — в `src/core/adapters/codex.ts`. В доступном rollout встречаются типы: `session_meta`, `turn_context`, `response_item`, `world_state`, `event_msg` (`task_started`, `thread_settings_applied`, `item_completed`, `task_complete`, `turn_aborted`).

Модель:

```json
{ "type": "session_meta", "payload": { "model_provider": "openai", … } }
{ "type": "turn_context", "payload": { "turn_id": "…", "model": "gpt-6.2-sol", "effort": …, "summary": "none" } }
```

- `turn_context.payload.model` — строка с идентификатором модели (подтверждено: `gpt-6.2-sol`).
- `session_meta.payload.model_provider` — провайдер (подтверждено: `openai`).
- При нескольких ходах `turn_context` повторяется; последний описывает текущую модель.

Usage: в единственном доступном rollout нет записей `event_msg` типа `token_count` (есть только `task_started` с `model_context_window`, `task_complete` с `duration_ms`). Формат `token_count` с `info.total_token_usage` встречается в новых версиях Codex, но на доступных данных не подтверждён, поэтому токены Codex — задача для отдельного change.

Адаптер `codex.ts` сейчас обрабатывает `session_meta` и `response_item`, а `turn_context` попадает под ранний `return` и игнорируется.

### Claude Code (частично, требует проверки)

Транскрипт Claude Code — JSONL; адаптер `src/core/adapters/claude.ts` уже читает `record.message` (`role`, `content`), но игнорирует `message.model` и `message.usage`. По документации формата у ассистентских записей есть `message.model` (например, `claude-sonnet-4-5-…`) и `message.usage` (`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`). На машине нет ни одного транскрипта `~/.claude`, поэтому эти поля не подтверждены реальными данными и в этом change не реализуются.

### generic / `session.v1` (недоступно по своей природе)

`src/core/adapters/generic.ts` читает только поля, которые уже есть в JSON: `id`, `source`, `title`, `directory`, `createdAt`, `updatedAt`, `events`, `fsDeltas`, `notes`, `reconstruction`. Модели и usage в формате нет. Санитизация (`sanitizeSession`) удаляет `origin`, `threadId`, `threadSource`, `agent` и локальные пути, но не трогает произвольные поля. Для переноса модели через экспорт достаточно добавить её чтение в `parseGenericSession` и оставить как есть в санитайзере.

### Сводка

| Источник | Модель | Провайдер | Токены (in/out/reasoning/cache) | Стоимость | Длительность | Шаги/вызовы |
| --- | --- | --- | --- | --- | --- | --- |
| opencode v2 | достоверно (сообщение; сессия — редко) | достоверно | достоверно (сообщение и сессия) | достоверно | размах событий (`time_busy`/`time_idle` — метки времени, не длительность) | достоверно (события) |
| opencode v1 | не проверено | не проверено | не проверено | не проверено | не проверено | достоверно (события) |
| Codex | достоверно (`turn_context`) | достоверно (`session_meta`) | не подтверждено (`token_count` отсутствует) | недоступно | достоверно (`task_complete.duration_ms`) | достоверно (события) |
| Claude Code | не подтверждено данными | не подтверждено | не подтверждено | недоступно | недоступно | достоверно (события) |
| generic `session.v1` | недоступно | недоступно | недоступно | недоступно | недоступно | достоверно (события) |

## Decisions

### Форма поля — `model: { id, provider? }`

В `SessionMeta` добавлен необязательный `model?: SessionModel`, где `SessionModel = { id: string; provider?: string }`. Версия `session.v1` не меняется: старые экспорты читаются, поле просто отсутствует. Объект (а не пара строк) выбран, чтобы позже добавить `variant`/`agent` без ломки формата, и чтобы источник мог сообщать провайдера отдельно от идентификатора.

### opencode: модель из последнего ассистентского сообщения

Сессионное поле `session_v2.model` заполнено редко, а `data.model` есть у каждого ассистентского хода. Берётся последняя указанная модель: это текущая модель на момент завершения сессии. Смены модели (`model-switched`) в этом change не отражаются — зафиксированы задачей.

### Codex: модель из `turn_context`, провайдер из `session_meta`

`turn_context` обрабатывается отдельной веткой (раньше запись игнорировалась), `session_meta` запоминает `model_provider`. Берётся последний `turn_context`. Токены Codex не реализуются, пока формат не подтверждён данными.

### Показ — только модель в шапке

Модель добавляется в строку метаданных (`src/App.tsx`, рядом с источником и директорией) через `sessionModelLabel` (`src/lib/sessionList.ts`). Если модели нет, ничего не добавляется. Токены и стоимость не показываются: сначала нужно решить формат (сумма по ходам против итога, единицы стоимости, кэш) — см. `tasks.md`.

### Санитизация сохраняет модель

Модель не является секретом и не содержит локальных путей, поэтому `sanitizeSession` её сохраняет, а `parseGenericSession` читает обратно. Экспорт и публикация получают модель автоматически как часть `Session`.

## Risks / Trade-offs

- **Неполное покрытие.** Реализована модель только для opencode v2 и Codex; Claude Code и v1-opencode остаются задачами. Это осознанный выбор: не выдумывать поля без подтверждения.
- **Смена модели внутри сессии.** Показывается последняя модель; для сессий с несколькими моделями это упрощение.
- **Стоимость и токены opencode.** Данные есть, но их показ требует решения по формату; отложено.

## Open Questions

- Показывать ли модель в списке сессий (`SessionPicker`) и в диалоге публикации, а не только в шапке.
- Как отображать сессии со сменой модели: последняя, список или диапазон.
- Токены: показывать итог сессии из `session_v2` или сумму по ходам; включать ли кэш отдельно.
- Стоимость: в какой валюте и как подписывать (opencode отдаёт абстрактные единицы провайдера).
- Claude Code: подтвердить `message.model`/`message.usage` на реальном транскрипте и добавить извлечение.
- opencode v1: проверить старую схему на реальной базе.
