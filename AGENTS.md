# AGENTS.md

Инструкции для агентов, работающих с репозиторием Rewind.

## Обязательные правила

- Язык интерфейса, документации и changelog — русский. Структурные заголовки OpenSpec и ключевые слова SHALL/MUST оставляй на английском.
- Изменения поведения сначала оформляй как OpenSpec-change в `openspec/changes/`, затем реализуй. Архивные changes в `openspec/changes/archive/` не переписывай.
- Любое изменение, заметное пользователю, добавляй в `CHANGELOG.md` в секцию `[Unreleased]` в категорию Added, Changed или Fixed. Делай это в том же change и коммите, а не отдельным шагом «к релизу».
- Внутренние рефакторинги, тесты, обновления зависимостей и правки CI в changelog не попадают, если они не меняют поведение продукта.
- Версию не поднимай вручную: `npm run release:prepare -- X.Y.Z` обновляет `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` и секцию changelog.
- Перед завершением работы запускай релевантные проверки: `npm run check`, `npm run build`, `npm run test:e2e`, а для Rust — `cargo test --manifest-path src-tauri/Cargo.toml`.
- Перед релизом запускай `npm run release:check`. Релиз без непустой секции changelog для версии тега не должен создаваться.
- Никогда не коммить, не печатать и не копировать приватные ключи, PFX и пароли. При подозрении на утечку следуй [docs/KEY_ROTATION.md](docs/KEY_ROTATION.md).

## Changelog

Формат — Keep a Changelog, версии — SemVer, записи — по-русски. Секции выпущенных версий идут от новой к старой, у каждой есть дата `YYYY-MM-DD`.

Пример записи в `[Unreleased]`:

```markdown
## [Unreleased]

### Added

- Показ заметок к новой версии в баннере обновления.

### Fixed

- Позиция прокрутки редактора остаётся внутри документа.
```

Подробный релизный процесс описан в [docs/RELEASING.md](docs/RELEASING.md).

## Проверки

- `npm run check` — typecheck, lint и unit-тесты.
- `npm run build` — production-сборка фронтенда.
- `npm run test:e2e` — Playwright на системном Edge.
- `cargo test --manifest-path src-tauri/Cargo.toml` — Rust-тесты.
- `openspec validate <change> --strict` — валидность OpenSpec-change.
