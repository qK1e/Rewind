# Tasks

## 1. Setup desktop-профиля

- [x] 1.1 Добавить dev-зависимости (`msedgedriver`, `webdriverio`, `@wdio/cli`, `@wdio/local-runner`, `@wdio/mocha-framework`, `@wdio/spec-reporter`) и npm-скрипт `test:e2e:desktop` (`tauri build --debug --no-bundle` → `wdio run wdio.desktop.conf.ts`); проверить `npm ci`, `npm run typecheck`. Продуктовый код и быстрый `test:e2e` не меняются. `tauri-driver` НЕ добавлять в npm (пакета нет) — требование `cargo install tauri-driver` документировать.
- [x] 1.2 Создать `wdio.desktop.conf.ts`: `hostname 127.0.0.1`, `port 4444`, `maxInstances 1`, `capabilities: [{ 'tauri:options': { application } }]`, `workers: 1`, специфика `e2e/desktop/**/*.wdio.ts`, таймауты, `@wdio/spec-reporter`, артефакты (логи/скриншоты) на падении; путь к exe `src-tauri/target/debug/rewind.exe`, env `REWIND_DESKTOP_APP`; проверить `npx wdio run wdio.desktop.conf.ts` на пустом наборе специфик (явный skip без драйверов, без падения быстрого Playwright-прогона).
- [x] 1.3 Реализовать lifecycle `tauri-driver` в `onPrepare`/`onComplete`: спавн дочернего процесса, `--native-driver` `msedgedriver`, ожидание готовности порта `127.0.0.1:4444`, kill на выходе, env для приложения (`REWIND_OPENCODE_DB`, `REWIND_OPENCODE_SNAPSHOT`, `REWIND_CODEX_HOME`, `REWIND_CODEX_ROOTS`); проверить, что дочерний процесс поднимается и завершается, и что приложение видит env.
- [x] 1.4 Реализовать детекцию и ЯВНЫЙ пропуск всего desktop-профиля с понятным сообщением (компонент + как поставить): Windows, собранный app, `tauri-driver` (`TAURI_DRIVER_PATH` → `~/.cargo/bin` → `PATH`), `msedgedriver` (`MSEDGEDRIVER_PATH`/`EDGEWEBDRIVER` → `node_modules/.bin` → `PATH`), системный Microsoft Edge; проверить пропуск при отсутствии каждого компонента и что exit не ломает `npm run test:e2e`.

## 2. Fixtures `e2e/desktop/fixtures/`

- [x] 2.1 Хелпер temp-каталога: создание изолированной структуры (`opencode/`, `codex/`, `claude/`, `project/`, `snapshot/`), копирование без абсолютных путей Windows, очистка в `onComplete`/`after`; проверить, что реальные `~/.local/share/opencode`, `~/.codex`, `~/.claude` не читаются и не модифицируются.
- [x] 2.2 Билдер opencode SQLite `opencode.db`: схема v1 `session`+`message`+`part`, опционально v2 `session_v2`+`session_message`+`session_part` (реальные колонки, см. `src-tauri/src/opencode.rs`), `node:sqlite`; `project_id`, `directory` → temp-проект; части `step-start`/`step-finish` со `snapshot` tree-хэшами, `patch`, `metadata.files`, tool `write`/`edit`; сессия v1 + сессия v2; поддержка append новых строк с ростом `time_updated`/`seq` для live; проверить `opencode_list_sessions` и `opencode_load_session` на собранном приложении и `cargo test`-совместимость схемы.
- [x] 2.3 Билдер snapshot-репозитория opencode: `git init` в `<tmp>/opencode/snapshot/<project_id>/<repo>`, `config` с `worktree = <tmp-project>`, tree-объекты `beforeTree`/`afterTree` (`git hash-object -w`, `git mktree`, `git commit-tree`, `git update-ref`), `objects/info/alternates`, `REWIND_OPENCODE_SNAPSHOT`; детерминированные имена/контент; проверить реальный `opencode_snapshot_deltas` возвращает конкретный `+`/`-`, а `opencode_snapshot_tree` — список путей.
- [x] 2.4 Фикстуры Codex: `REWIND_CODEX_HOME`, `REWIND_CODEX_ROOTS`, `state_*.sqlite`, rollout `rollout-*.jsonl`; проверить `codex_list_sessions` и открытие/реконструкцию Codex-сессии.
- [x] 2.5 Фикстура Claude Code: минимальный `.jsonl`-транскрипт (`sessionId`, `cwd`, `message`, `tool_use`, `tool_result`, `timestamp`); проверить `load_text_session` и открытие Claude-сессии по пути.
- [x] 2.6 Рабочий каталог со снапшотами: temp-проект, `git init`, исходный файл, `worktree` snapshot-репозитория и `directory` сессии; приложение ничего в нём не меняет; проверить нормализацию путей (`\`/`/`, регистр, хвостовой `/`).

## 3. Сквозные сценарии `e2e/desktop/*.wdio.ts`

- [x] 3.1 **Список сессий**: реальный `opencode_list_sessions` по temp SQLite показывает opencode-сессию; `codex_list_sessions` по temp codex показывает Codex-сессию; Claude-транскрипт открывается по пути; пустой/несуществующий источник → понятное пустое состояние, не падение; проверить `data-testid` `open-sessions`.
- [x] 3.2 **Открытие**: выбор сессии → `opencode_load_session` + `opencode_snapshot_deltas`; `session-title`, число шагов `step-position`, диалог; открытие Codex/Claude не регрессирует.
- [x] 3.3 **Реконструкция файлов**: на шаге с изменением файл содержит `after`-контент из реального snapshot-репозитория; `opencode_snapshot_deltas` возвращает `steps`/`files`; `data-testid` `file-item`, `code-path`, `diff-view`.
- [x] 3.4 **Snapshot недоступен**: snapshot-каталог отсутствует/битый → `unavailable` + patch-fallback, воспроизведение не падает, явный индикатор fallback.
- [x] 3.5 **Перемотка**: scrubber/seek на реальной сессии → `N/M`, состояние файлов на выбранном шаге, виртуальная ФС восстанавливается из снапшотов; пошаговое воспроизведение работает; `data-testid` `scrubber`, `play-toggle`.
- [x] 3.6 **Live-режим (opencode)**: включить live → `opencode_session_version`/`session_live_probe` опрашивают; append строк в temp SQLite с ростом `time_updated` → `opencode_load_session_since`/`session_live_read_tail` дочитывают; новый шаг/счётчик новых шагов, позиция не сбрасывается; выключение live работает.
- [x] 3.7 **Live-режим (Codex/Claude)**: append в temp `.jsonl` → `session_live_probe`/`session_live_read_tail` дочитывают; перезапись источника → live останавливается, состояние не сбрасывается.
- [x] 3.8 **`location-switched`**: переключение в worktree → шаг в worktree + снапшот из snapshot-репозитория этого worktree; возврат обратно.
- [x] 3.9 Использовать только существующие `data-testid`; без моков `invoke`; `workers: 1`; явные `waitUntil`-ожидания и таймауты; проверить полный `npm run test:e2e:desktop` зелёным и что `npm run test:e2e` остаётся зелёным.

## 4. CI и документация

- [x] 4.1 Добавить отдельный CI-job `desktop-e2e` (windows-latest, параллельно `checks`, не блокирует его): `npm ci` → Setup Rust → `cargo install tauri-driver` → `msedgedriver` → проверка системного Edge → `npm run test:e2e:desktop`; кэши; артефакты на падении; явный пропуск при недоступности драйвера/Edge; существующий `checks`/`E2E tests` не меняются; проверить `.github/workflows/ci.yml` валиден.
- [x] 4.2 Документировать в `README.md` и `docs/`: требования (Windows, системный Edge, WebView2, `cargo install tauri-driver`, npm `msedgedriver`, Node 24/22 с `node:sqlite` для фикстур), команда `npm run test:e2e:desktop`, env `TAURI_DRIVER_PATH`/`MSEDGEDRIVER_PATH`/`EDGEWEBDRIVER`/`REWIND_DESKTOP_APP`, поведение пропуска, изоляция данных (temp, `REWIND_*`, ничего пользовательского не трогается), отличие от быстрого `test:e2e`, что сборка перед прогоном `tauri build --debug --no-bundle`; проверить, что описанная команда работает.
- [x] 4.3 Интеграционная проверка: `npm run test:e2e:desktop` зелёный локально; `npm run check` (typecheck + lint + `npm test`); `cargo test --manifest-path src-tauri/Cargo.toml`; `npm run test:e2e` зелёный; продуктовый код и `session.v1` не изменены; `openspec validate add-desktop-e2e --strict`.

## Workflow follow-up

- Запустить `openspec validate add-desktop-e2e --strict`.
- Сверить реализацию с proposal/design; не менять продуктовый код и `session.v1`.
- Архивировать change через `openspec archive add-desktop-e2e` после выполнения требований ревью (см. `docs/ROADMAP.md` «Порядок работы», `openspec-archive-change`).
