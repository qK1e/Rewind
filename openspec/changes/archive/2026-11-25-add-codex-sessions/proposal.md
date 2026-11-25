# Proposal

## Why

ReviewViewer умеет открывать сессии opencode, Claude Code и универсальный JSON, но не умеет читать сессии Codex CLI, хотя их логи лежат локально в `~/.codex/sessions` в формате rollout JSONL. Без адаптера Codex целый класс реальных сессий недоступен для просмотра, а контракт `fsDeltas` остаётся неиспользованным для второго источника.

## What Changes

- Новый Rust-модуль чтения сессий Codex: список rollout-файлов из `~/.codex/sessions` (с переопределением через `REVIEWVIEWER_CODEX_HOME`) с идентификатором, заголовком, рабочей директорией и временем; загрузка содержимого файла.
- Новый адаптер `src/core/adapters/codex.ts`: rollout JSONL → `session.v1` (сообщения, reasoning, `shell_command` как `bash`, `apply_patch` как tool с патчем), фильтрация служебных инъекций Codex и дублей из `event_msg`.
- Провайдер реконструкции для Codex: разбор формата `*** Begin Patch` и best-effort применение патчей к виртуальной ФС; шаги, для которых базовое содержимое известно, получают `fsDeltas`, остальные сохраняют patch-fallback из `patch_apply_end`.
- Выбор сессий в UI: список открывает и opencode, и Codex-сессии, с указанием источника.
- Тесты: unit-тесты адаптера и реконструкции на фикстурах rollout, Rust-тест списка Codex-сессий.
- README и спецификация обновляются, ограничения Codex-реконструкции фиксируются явно.

## Capabilities

### New Capabilities

- `codex-sessions`: чтение сессий Codex CLI из rollout JSONL, их нормализация в `session.v1`, best-effort реконструкция изменений файлов по патчам `apply_patch` и деградация к patch-fallback.

### Modified Capabilities

<!-- Существующие требования не меняются: контракт fs-reconstruction остаётся источник-независимым. -->

## Impact

- Rust: новый `src-tauri/src/codex.rs`, регистрация команд в `lib.rs`.
- TypeScript: `src/core/adapters/codex.ts`, `src/core/sessionLoader.ts`, `src/App.tsx`, `src/components/SessionPicker.tsx`, `src/core/model.ts` (источник `codex`).
- Тесты: `src/core/__tests__/codex.test.ts`, расширение `sessionLoader.test.ts`.
- Документация: `README.md` (статус, план, ограничения).
- Зависимости не добавляются; сеть не используется.
