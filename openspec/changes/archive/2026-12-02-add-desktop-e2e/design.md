# Design

## Context

См. proposal.md — Why. Фиксируем только текущее состояние и ограничения.

Текущие e2e (`e2e/*.spec.ts`, `playwright.config.ts`) — браузерный профиль: `@playwright/test`, `channel: 'msedge'`, `testDir: './e2e'`, `testMatch` по умолчанию `**/*.@(spec|test).?(c|m)[jt]s?(x)`, webServer `npm run dev` на `http://127.0.0.1:1420`, `workers: 1`. Tauri API мокается `page.addInitScript`, который ставит `window.__TAURI_INTERNALS__` с JS-функцией `invoke`; `isTauriRuntime()` (`src/core/sessionLoader.ts`) проверяет наличие `__TAURI_INTERNALS__`, поэтому в браузерном профиле мок получает реальные `invoke`-вызовы. Реальные Rust-команды и работа с SQLite/снапшотами в текущем профиле не проверяются.

Desktop-приложение — Tauri v2 (`identifier: com.rewind.desktop`, `productName: Rewind`, `withGlobalTauri: true`, окно 1360×860), Windows + WebView2. Команды (`src-tauri/src/lib.rs` `invoke_handler`): `opencode_list_sessions`, `opencode_load_session`, `opencode_session_version`, `opencode_load_session_since`, `session_live_probe`, `session_live_read_tail`, `load_text_session`, `codex_list_sessions`, `opencode_snapshot_delta`, `opencode_snapshot_deltas`, `opencode_snapshot_tree`. В debug-сборке дополнительно подключается `tauri-plugin-mcp-bridge` на `127.0.0.1`, продуктовое поведение он не меняет.

Источники данных (всё read-only, пути резолвятся в Rust):

- **opencode**: SQLite `opencode.db`, переопределение `REWIND_OPENCODE_DB`, иначе `~/.local/share/opencode/opencode.db`. Схема v1 `session` + `message` + `part`, опционально v2 `session_v2` + `session_message` + `session_part` (таблица `session` остаётся fallback). Подключение `SQLITE_OPEN_READ_ONLY`, `busy_timeout` 5 с. `project_id` читается из сессии.
- **snapshot-репозитории opencode**: git-репозитории `<snapshotRoot>/<project_id>/<repo>`, `snapshotRoot` = `REWIND_OPENCODE_SNAPSHOT`, иначе `<dirname(REWIND_OPENCODE_DB)>/snapshot`, иначе `~/.local/share/opencode/snapshot`. Выбор репозитория по `worktree` из `config` с нормализацией `\`→`/`, снятием хвостового `/`, lowercase; при неоднозначности — самый новый. Дельты считаются `git diff-tree` между `beforeTree`/`afterTree`, `objects/info/alternates` поддерживается. Снапшоты недоступны → `unavailable` + patch-fallback, не ошибка.
- **Codex**: `REWIND_CODEX_HOME` (иначе `~/.codex`), `REWIND_CODEX_ROOTS`, `state_*.sqlite`, rollout-файлы `rollout-*.jsonl`.
- **Claude Code**: текстовый транскрипт `.jsonl`, чтение через `load_text_session(path)`.
- **Live-режим**: `session_live_probe`, `session_live_read_tail`, `opencode_session_version`, `opencode_load_session_since`, `session-live` worker; событие `location-switched`, текстовые источники `TextFileLiveSource`, `OpencodeLiveSource`.

CI `checks` (`.github/workflows/ci.yml`, windows-latest): `npm ci` → typecheck → lint → `npm test` → build → `npm run test:e2e` (браузерный Playwright) → Rust `cargo test`. Этот быстрый прогон нельзя ломать.

Конфиг OpenSpec: `schema: spec-driven`, язык артефактов — русский, структурные заголовки и SHALL/MUST — английские. У change `add-desktop-e2e` `skip_specs: true`, поэтому дельта-спеки `specs/**` не создаются.

## Goals / Non-Goals

**Goals:**

- Отдельный desktop-профиль e2e, запускающий **собранное** приложение Tauri (не браузерную демо-страницу, не `vite` dev-server), с проверкой реальных `invoke`-команд Rust-слоя.
- Изолированные фикстуры во временном каталоге; никакие пользовательские данные `~/.local/share/opencode`, `~/.codex`, `~/.claude` не читаются и не модифицируются.
- Сквозные сценарии на реальных командах: список сессий, открытие, реконструкция файлов (snapshot + patch-fallback), перемотка, live-режим.
- npm-скрипт локального запуска и отдельный CI-job; явный, заметный пропуск (skip), если `tauri-driver`, нативный драйвер (`msedgedriver`) или системный Edge недоступны.
- Документация требований и команды запуска.

**Non-Goals:**

- Продуктовый код и формат `session.v1` не меняются; никаких изменений в `src/`, `src-tauri/`.
- Текущий быстрый браузерный Playwright-прогон (`test:e2e`, `e2e/*.spec.ts`, `playwright.config.ts`) не меняется и не замедляется.
- Проверка установщиков/подписи (`nsis`/`msi`, Authenticode, updater) — отдельный change `require-signed-installers`; desktop e2e запускает собранный exe без бандлинга.
- Не-Windows платформы для desktop-профиля; текущий CI — Windows.
- Моки Rust-команд в desktop-профиле — весь смысл профиля в реальных `invoke`.

## Decisions

### 1. Отдельный профиль в `e2e/desktop/`, отдельный конфиг `wdio.desktop.conf.ts`

Сценарии — `e2e/desktop/**/*.wdio.ts`, фикстуры — `e2e/desktop/fixtures/`. Расширение `.wdio.ts` **не** совпадает с Playwright `testMatch`, поэтому быстрый Playwright-прогон с `testDir: './e2e'` не подхватит desktop-сценарии; `testIgnore` в `playwright.config.ts` не требуется (и не трогается).

**Альтернатива**: добавить `projects` в `playwright.config.ts`. Отклонено — см. решение 2.

### 2. Раннер desktop-профиля — WebdriverIO, а не `@playwright/test`

`@playwright/test` работает по CDP (`connectOverCDP`, `chromium`), а `tauri-driver` предоставляет **W3C WebDriver**-эндпоинт; Playwright не умеет подключаться к WebDriver-серверу. Официальный Tauri v2-путь для e2e через `tauri-driver` — WebdriverIO. Поэтому desktop-профиль использует `webdriverio@10` + `@wdio/cli`, `@wdio/local-runner`, `@wdio/mocha-framework`, `@wdio/spec-reporter`.

**Расхождение с proposal.md**: там сказано «`playwright.config.ts` или отдельный конфиг desktop-профиля». Отдельный конфиг создаётся, но это `wdio.desktop.conf.ts`, а не второй Playwright-конфиг; текущий `playwright.config.ts` не меняется. Требования сценариев, набор фикстур, npm-скрипт, CI-job и пропуск при недоступности драйвера/Edge сохраняются без изменений.

### 3. `tauri-driver` + `msedgedriver`, процессы поднимаются в конфиге

- `tauri-driver` запускается как дочерний процесс в `onPrepare`, слушает `127.0.0.1:4444`, ожидание готовности порта, завершение в `onComplete`.
- Нативный драйвер — `msedgedriver`, путь передаётся `tauri-driver --native-driver <path>`; на Windows драйвер должен соответствовать версии системного Edge (WebView2). Резолв пути: env `MSEDGEDRIVER_PATH`/`EDGEWEBDRIVER` → `node_modules/.bin/msedgedriver` → `PATH`.
- `capabilities`: `maxInstances: 1`, `'tauri:options': { application: <path-to-exe> }`; без `browserName`, без `services`, без webServer.
- **Расхождение с proposal.md**: там сказано «dev-зависимости `tauri-driver` и msedgedriver». npm-пакета `tauri-driver` **не существует** (`npm view tauri-driver` → 404); `tauri-driver` — cargo-бинарь (`cargo install tauri-driver`), локально и в CI. npm-dev-зависимость `msedgedriver` есть и добавляется. Резолв `tauri-driver`: env `TAURI_DRIVER_PATH` → `~/.cargo/bin/tauri-driver` → `PATH`. Если бинарь не найден — skip.

### 4. Пропуск при недоступности драйвера/Edge (явный, а не тихий)

Перед прогоном проверяется, в порядке приоритета: наличие собранного приложения; `tauri-driver`; `msedgedriver`; системный Microsoft Edge (WebView2); Windows. Если чего-то нет — весь desktop-профиль пропускается с понятным сообщением (какой компонент отсутствует и как его поставить), exit code не маскирует причину и не ломает быстрый Playwright-прогон. В CI-job компоненты устанавливаются явно, чтобы пропуск там был исключением, а не нормой.

### 5. Сборка приложения перед прогоном

npm-скрипт `test:e2e:desktop` = `tauri build --debug --no-bundle` (frontend `npm run build` через `beforeBuildCommand`, Rust debug, без бандлинга/updater-артефактов, чтобы не требовать ключи подписи) → `wdio run wdio.desktop.conf.ts`. Путь к exe `src-tauri/target/debug/rewind.exe`, переопределение env `REWIND_DESKTOP_APP`. Отдельный `test:e2e:desktop:run` (только прогон по уже собранному приложению) не заводится — сборка всегда перед прогоном, как в proposal. В этом worktree `node_modules` устанавливается `npm ci`, как в CI.

**Альтернатива**: release-сборка с бандлингом/установщиком. Отклонено — цель профиля проверить поведение приложения, а не упаковку; подпись — отдельный change.

### 6. Изоляция данных: временный каталог + существующие `REWIND_*`

На каждый прогон создаётся temp-каталог; приложение получает env, заданный дочернему процессу `tauri-driver` при спавне (приложение наследует его от `tauri-driver`):

- `REWIND_OPENCODE_DB=<tmp>/opencode/opencode.db`
- `REWIND_OPENCODE_SNAPSHOT=<tmp>/opencode/snapshot`
- `REWIND_CODEX_HOME=<tmp>/codex`, `REWIND_CODEX_ROOTS=<tmp>/codex/...`
- пользовательские домашние каталоги не читаются; фикстуры копируются/генерируются в temp, исходные не модифицируются; temp удаляется в `after`/`onComplete`.

### 7. Фикстуры генерируются на лету, а не коммитятся бинарными

В `e2e/desktop/fixtures/` — код-билдеры, создающие фикстуры в temp на каждый прогон (без привязки к абсолютным путям Windows):

- **opencode SQLite**: создание `opencode.db` (`session` + `message` + `part`, опционально `session_v2` + `session_message` + `session_part` с реальной схемой колонок, см. `src-tauri/src/opencode.rs`) через `node:sqlite` (Node 24; на Node 22 требуется поддержка `node:sqlite` или `--experimental-sqlite`) либо вспомогательный `sqlite3`-CLI; `project_id`, `directory` указывают на temp-«рабочий каталог»; части `step-start`/`step-finish` с `snapshot` tree-хэшами, `patch`, `metadata.files`, tool `write`/`edit`. Одна сессия v1 + одна v2; live-сценарий подразумевает дописывание строк (для opencode `time_updated`/`seq` растут).
- **snapshot-репозиторий opencode**: `git init` в `<tmp>/opencode/snapshot/<project_id>/<repo>`, `config` с `worktree = <tmp-рабочий-каталог>`, tree-объекты для `beforeTree`/`afterTree` (например `git hash-object -w`, `git mktree`, `git commit-tree`, `git update-ref`), `objects/info/alternates` на репозиторий рабочего каталога — как у настоящего opencode. Имена файлов/контент детерминированы; сценарий реконструкции проверяет конкретный `+`/`-` в diff и файл в дереве. Отдельный сценарий «snapshot недоступен» — snapshot-каталог отсутствует → patch-fallback.
- **Codex**: `REWIND_CODEX_HOME`, `state_*.sqlite`, rollout `rollout-*.jsonl`.
- **Claude Code**: минимальный `.jsonl`-транскрипт (`sessionId`, `cwd`, `message`, `tool_use`, `tool_result`, `timestamp`).
- **рабочий каталог со снапшотами**: temp-каталог проекта, `git init`, исходный файл, помещается в `worktree` snapshot-репозитория и `directory` сессии; ничего в нём не меняется приложением.

### 8. Сценарии (desktop, на реальных командах)

Набор `e2e/desktop/*.wdio.ts`, `workers: 1`, без моков `invoke`; последовательные шаги внутри сценария; явные таймауты:

1. **Список сессий**: открыть приложение → список содержит opencode-сессию (реальный `opencode_list_sessions` по temp SQLite) и Codex-сессию (`codex_list_sessions` по temp codex); Claude-транскрипт открывается по пути (`load_text_session`). Пустой/несуществующий источник → понятное пустое состояние, не падение.
2. **Открытие**: выбрать сессию → `opencode_load_session`/`opencode_load_session_since` + `opencode_snapshot_deltas` → заголовок, число шагов, диалог; `session-title`, `step-position` (см. `data-testid` существующего UI — сценарии переиспользуют их, новых `data-testid` в продуктовом коде не добавляем).
3. **Реконструкция файлов**: на шаге с изменением файл содержит `after`-контент из реального snapshot-репозитория; `opencode_snapshot_deltas` возвращает `steps` с `files`; отдельный `opencode_snapshot_tree` при необходимости; сценарий «snapshot недоступен» → patch-fallback (`Конфликт`/`нет дельты` не ломают воспроизведение); Codex/Claude-реконструкция не регрессирует относительно текущего поведения.
4. **Перемотка**: scrubber/`seek` на реальной сессии → корректная позиция `N/M`, состояние файлов на выбранном шаге, виртуальная ФС восстанавливается из снапшотов; пошаговое воспроизведение работает.
5. **Live-режим**: включить live → `session_live_probe`/`opencode_session_version` опрашивают источник; дописать в temp-источник новое событие (opencode: строки в SQLite с ростом `time_updated`; Codex/Claude: append в `.jsonl`) → `session_live_read_tail`/`opencode_load_session_since` дочитывают, появляется новый шаг/счётчик новых шагов, позиция не сбрасывается; `location-switched` → шаг в worktree + снапшот из его snapshot-репозитория; перезапись источника → live останавливается, состояние не сбрасывается; выключение live работает.

Сценарии опираются на существующие `data-testid` (`open-sessions`, `session-title`, `scrubber`, `play-toggle`, `step-position`, `file-item`, `code-path`, `diff-view`, `step-*` и т.п.); новых продуктовых полей/команд не вводится.

### 9. Отдельный CI-job, быстрый прогон не трогаем

Новый job `desktop-e2e` (windows-latest) **параллельно** `checks`, не входит в него: `npm ci` → Setup Rust → `cargo install tauri-driver` (кэш) → npm `msedgedriver`, системный Edge (на windows-latest уже есть, проверка `msedge`) → `npm run test:e2e:desktop`. Артефакты на падении: WDIO-логи, скриншоты, temp-фикстуры. Job не ставит зависимость блокировки `checks`; пропуск по отсутствию драйвера/Edge остаётся явным (решение 4). Существующий `E2E tests` в `checks` не меняется.

### 10. Документация

`README.md` и `docs/`: раздел desktop e2e — требования (Windows, системный Edge, `cargo install tauri-driver`, npm `msedgedriver`, WebView2), команда `npm run test:e2e:desktop`, env `TAURI_DRIVER_PATH`/`MSEDGEDRIVER_PATH`/`REWIND_DESKTOP_APP`, поведение пропуска, изоляция данных (temp, `REWIND_*`), отличие от быстрого `test:e2e`. Продуктовое поведение не меняется.

## Risks / Trade-offs

- **`tauri-driver` отсутствует на npm** (проверено `npm view tauri-driver` → 404). → Cargo-инсталляция + явный пропуск; расхождение с proposal зафиксировано в решении 3.
- **Playwright не говорит по WebDriver.** → Отдельный раннер WebdriverIO для desktop-профиля; быстрый Playwright-прогон не затрагивается; расширение `.wdio.ts` исключает сценарии из Playwright `testMatch` (решении 1–2).
- **Совпадение версии `msedgedriver` и системного Edge.** → Проверка перед прогоном + понятный пропуск; в CI windows-latest установить соответствующий драйвер; документировать.
- **Сложность фикстуры snapshot-репозитория.** Реальный opencode-формат snapshot-репозитория не публичен полностью; приложение требует только git-репозиторий + `config worktree` + tree-хэши. → Детерминированный билдер на `git` CLI; сценарий «snapshot недоступен» покрывает деградацию. → если понадобится точная реплика opencode, уточнить по локальным snapshot-репозиториям в Open Questions.
- **Схема opencode v2.** Точные колонки `session_v2`/`session_message`/`session_part` могут отличаться по версиям; приложение делает `has_v2_schema` + fallback на v1. → Фикстура использует минимальную стабильную схему, проверяемую `cargo test`; v1-сценарий как fallback.
- **Время CI.** Отдельный job дублирует `npm ci` + Rust-сборку + сборку приложения. → Кэши `Swatinem/rust-cache`, `setup-node` cache, `cargo install tauri-driver` кэш; job отдельный, не удлиняет `checks`.
- **WebView2/Edge версии на машинах разработчиков.** → Явный пропуск + документация; без молчаливой деградации.
- **Live-сценарии асинхронны.** Поллинг/дочитывание, тайминг. → `maxInstances: 1`, явные ожидания (WDIO `waitUntil`), таймауты, детерминированные append-фикстуры; не `sleep`-хаки без проверки состояния.
- **`tauri-plugin-mcp-bridge` в debug.** → Не влияет на сценарии; локалхост-only.

## Migration Plan

Нет миграции продуктового кода и данных. Внедрение additive: новый каталог `e2e/desktop/`, `wdio.desktop.conf.ts`, npm-скрипт `test:e2e:desktop`, dev-зависимости (`msedgedriver`, `webdriverio`, `@wdio/*`), CI-job `desktop-e2e`, документация. Откат — удалить эти файлы/job; `checks` не затронут. `tauri-driver` вне пакета проекта (cargo), не влияет на поставку.

## Open Questions

- Точная реплика формата snapshot-репозитория opencode (внутренние файлы помимо `config worktree`, `alternates`, tree-объекты): уточнить по локальным репозиториям `~/.local/share/opencode/snapshot/`. Не блокирует дизайн: приложению достаточно git-репозитория + `worktree` + tree-хэшей, деградация покрыта patch-fallback. (Дефекты текущей реализации при пустом/битом snapshot не меняются этим change.)
- Нужен ли в CI `msedgedriver`, скачиваемый npm-пакетом, или системный `msedgedriver`, поставляемый с Edge — уточнить при реализации job `desktop-e2e`; оба пути поддерживаются резолвом из решения 3.
