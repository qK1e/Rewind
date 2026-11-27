# Proposal

## Why

Название ReviewViewer описательное, но длинное и не отражает главную метафору продукта — просмотр работы ИИ-агента с перемоткой. Публичного релиза ещё нет (версия 0.1.0, установщики выходят черновиком), поэтому сейчас самое дешёвое время сменить имя целиком: в интерфейсе, идентификаторе приложения и технических именах. После первого публичного релиза смена `identifier` и переменных окружения стала бы болезненной для пользователей.

## What Changes

- Отображаемое имя меняется на **Rewind**: заголовок окна, шапка приложения, `<title>` в `index.html`, README и GLOSSARY.
- Tauri: `productName` → `Rewind`, `identifier` → `com.rewind.desktop`, заголовок окна → `Rewind`.
- Технические имена: npm-пакет `reviewviewer` → `rewind`, Cargo-пакет `review-viewer` → `rewind`, библиотека `review_viewer_lib` → `rewind_lib`, ссылка в `main.rs`.
- Переменные окружения получают префикс `REWIND_`: `REWIND_OPENCODE_DB`, `REWIND_OPENCODE_SNAPSHOT`, `REWIND_CODEX_ROOTS`, `REWIND_CODEX_HOME`.
- Служебные имена в тестах и git-снапшотах (`reviewviewer-*`, автор коммитов `ReviewViewer`) заменяются на `rewind-*` / `Rewind`.
- Иконки приложения и favicon заменяются с литер `RV` на символ перемотки; мастер-файл — `src-tauri/app-icon.svg`, платформенные наборы генерируются из него.
- Названия в workflow релиза и документации приводятся к Rewind.
- **BREAKING**: старые переменные `REVIEWVIEWER_*` перестают читаться, алиасы не сохраняются. Приложение не хранит пользовательских настроек, поэтому миграция данных не требуется; ранее установленная копия с идентификатором `com.reviewviewer.desktop` и новая считаются разными приложениями.

Поведение воспроизведения, адаптеры источников, формат `session.v1`, таймлайны и панели не меняются: это переименование, а не функциональная доработка.

## Capabilities

### New Capabilities

- `app-identity`: имя продукта и окна, идентификатор бандла, технические имена пакетов и префикс переменных окружения, а также согласованность этих имён в документации и релизном workflow.

### Modified Capabilities

- `codex-sessions`: сценарий переопределения каталога сессий использует `REWIND_CODEX_HOME` и `REWIND_CODEX_ROOTS` вместо `REVIEWVIEWER_CODEX_HOME`.

## Impact

- `package.json`, `package-lock.json` — имя npm-пакета.
- `src-tauri/tauri.conf.json` — `productName`, `identifier`, заголовок окна.
- `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/src/main.rs` — имена Cargo-пакета и библиотеки.
- `src/App.tsx` — надпись в шапке; `index.html` — `<title>`.
- `src-tauri/src/opencode.rs`, `snapshot.rs`, `codex.rs` — чтение `REWIND_*`, служебные имена временных каталогов и автор коммитов в тестах.
- `.github/workflows/release.yml` — имя и описание чернового релиза.
- `README.md`, `GLOSSARY.md` — название, переменные окружения и примеры.
- `src-tauri/app-icon.svg`, `src-tauri/icons/`, `public/favicon.svg` — новый знак Rewind вместо литер `RV`.
- `openspec/specs/codex-sessions/spec.md` — сценарий с переменной окружения.
- Тесты, использующие старые переменные окружения или строку названия, обновляются вместе с кодом; новых зависимостей нет.
- Вне рамок: переименование каталога репозитория и самого OpenSpec-проекта, миграция данных установленной копии, сохранение старых env-алиасов, визуальный редизайн интерфейса.
