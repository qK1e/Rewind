# Proposal

## Why

В Codex 0.17x создание файла приходит как `FileChange` со списком `changes[path] = {type: "add", content: "..."}` и без `unified_diff`. Адаптер читает только `unified_diff`, поэтому в виртуальную ФС записывается пустая строка: файл в дереве выглядит реконструированным, а редактор показывает «0 строк». На реальной сессии 4 из 7 восстановленных файлов оказались пустыми, и последующие правки этих файлов тоже не применялись.

## What Changes

- `FileChange` с `type: "add"` SHALL давать реконструированное изменение `create` с содержимым из `content`, а не из отсутствующего diff.
- Внутренний `ToolPatch` передаёт `content` наряду с diff, чтобы реконструкция не зависела от наличия unified diff.
- Последующие `FileChange` с `unified_diff` (`update`) применяются к восстановленному содержимому так же, как сейчас для `apply_patch` (файл создан → изменён → показывается корректное состояние на каждом шаге).
- Сводные патчи шага (`patchChanges`, `collectPatchResults`) учитывают добавления с `content`, чтобы карточка шага и навигация по изменениям не теряли созданные файлы.
- Если `content` отсутствует (старые логи и старый формат), поведение остаётся прежним: файл помечается «только diff».
- Формат `session.v1` и контракт `fsDeltas` не меняются.

Вне рамок: реконструкция файлов, существовавших до сессии (в логах Codex нет их содержимого), и поддержка новых типов `FileChange`, отличных от `add` / `update` / `delete` / `move`.

## Capabilities

### New Capabilities

Нет.

### Modified Capabilities

- `codex-sessions`: требование «Best-effort реконструкция файлов Codex» расширяется на `FileChange` с полем `content` — созданный файл SHALL восстанавливаться с содержимым и участвовать в цепочке последующих правок.

## Impact

- `src/core/adapters/codex.ts` — `patchChanges` (`content` не отбрасывается) и обработка `FileChange` в `buildCodexSession`.
- `src/core/adapters/codexPatches.ts` — `applyPatchChanges` для `create` берёт содержимое из `content`, `applyUnifiedDiff` применяется к восстановленному файлу.
- `src/core/model.ts` — тип `ToolPatch` при необходимости получает поле с содержимым.
- Тесты: unit-фикстура `FileChange add` + последующий `update` даёт непустое содержимое и корректный diff; регрессия на файл без `content` остаётся «только diff»; e2e/проверка на реальной сессии Codex 0.17x.
- Документация: `README.md` (описание поддержки `FileChange`), при необходимости `GLOSSARY.md`.
- Новых зависимостей нет; поведение других источников (opencode, Claude Code, universal JSON) не меняется.
