# Proposal

## Why

Claude Code — единственный крупный источник, который до сих пор не заполняет `Session.fsDeltas`: история файлов работает через старый replay, правки существующих файлов падают в конфликт, а контент `Read` вообще не используется для засева ФС. При этом транскрипты Claude Code содержат структурированный `toolUseResult` с полным содержимым файла до и после правки, поэтому источник может давать такую же точную реконструкцию, как opencode и Codex.

## What Changes

- Новый провайдер реконструкции для Claude Code: шаги `Write`, `Edit` и `MultiEdit` формируют источник-независимые `FsDelta` с точными `before`/`after`.
- `Read` с полным содержимым файла засевает виртуальную ФС; частичные чтения (offset/limit, обрезка по токенам) не засевают, чтобы не выдать неполный файл за целый.
- Приоритет данных: структурированный `toolUseResult` (`originalFile`, `content`, `file.content`) → накопленное состояние по предыдущим шагам → отсутствие дельты с текущим fallback. Ошибки инструментов и неподтверждённые правки дельт не создают.
- `MultiEdit` распознаётся как отдельная tool-форма с упорядоченным списком правок; виртуальная ФС применяет их последовательно, карточка инструмента показывает путь и количество правок.
- Сессия Claude, загруженная из файла, получает `fsDeltas` в `loadSessionFromPath`; поведение остальных источников не меняется.
- Добавляется синтетическая демо-сессия Claude Code (`?demo=claude` и кнопка на онбординге) на основе реалистичного транскрипта: без реальных логов пользователь видит засев из `Read`, `Edit` существующего файла без конфликта, `MultiEdit` и `Write` нового файла.
- Обновляются README, глоссарий при необходимости, unit- и e2e-тесты.

Вне рамок: обнаружение и список локальных сессий Claude, реконструкция изменений от `Bash` и удалений, `NotebookEdit`, `apply_patch` (Claude Code его не использует), пользовательские модификации правок (`userModified`) — для них остаётся fallback.

## Capabilities

### New Capabilities

- `claude-sessions`: загрузка транскрипта Claude Code в `session.v1`, засев ФС из `Read`, реконструкция изменений `Write`/`Edit`/`MultiEdit` и деградация к fallback при неполных или отсутствующих структурированных данных.

### Modified Capabilities

Нет: контракт `fs-reconstruction` уже допускает реконструкцию от любого источника и не меняет требований.

## Impact

- `src/core/adapters/claude.ts` — разбор `toolUseResult`, засев `read_file`, распознавание `MultiEdit`.
- Новый `src/core/adapters/claudeDeltas.ts` — сбор структурированных результатов и построение `FsDelta`.
- `src/core/model.ts`, `src/core/adapters/tools.ts`, `src/core/adapters/generic.ts`, `src/core/engine/virtualFs.ts`, `src/lib/toolInfo.ts` — tool-форма `multi_edit` и её применение.
- `src/core/sessionLoader.ts` — подключение дельт при открытии Claude-файла.
- `src/core/demo/claudeDemo.ts`, `src/App.tsx`, `src/components/SessionPicker.tsx` — демо-режим.
- Тесты: unit для адаптера, дельт, `MultiEdit` и replay; e2e для демо Claude.
- Документация: `README.md`, при необходимости `GLOSSARY.md`.
- Новых зависимостей и сетевого доступа нет; формат транскрипта остаётся внутренней деталью с graceful degradation.
