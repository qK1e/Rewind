# Desktop E2E

`npm run test:e2e:desktop` — отдельный профиль end-to-end тестов, который
запускает **собранное** Tauri-приложение и проверяет реальные `invoke`-команды
Rust-слоя: SQLite opencode, индекс и rollout Codex, git-снапшоты, live-чтение.
Он не заменяет быстрый Playwright-профиль `npm run test:e2e`: тот работает с
браузерной сборкой и замоканным Tauri API.

## Чем отличается от `npm run test:e2e`

| | `npm run test:e2e` | `npm run test:e2e:desktop` |
| --- | --- | --- |
| Приложение | Vite dev-server в браузере | собранный `Rewind.exe` |
| Раннер | Playwright (CDP) | WebdriverIO + `tauri-driver` (WebDriver) |
| Tauri API | мок `window.__TAURI_INTERNALS__` | настоящие команды Rust |
| Данные | фикстуры в JS | временная SQLite, git-снапшоты, JSONL |
| Скорость | быстрый, в `checks` | отдельный CI-job `desktop-e2e` |

## Требования

- Windows 10/11 x64 (desktop-профиль управляет WebView2 через WebDriver).
- Node.js 24+ (фикстуры используют `node:sqlite`). Node 22.5+ тоже подходит;
  на старых сборках Node 22 нужен `--experimental-sqlite`.
- `git` в `PATH`: фикстуры создают снапшот-репозитории, приложение читает их.
- Системный Microsoft Edge (WebView2).
- `tauri-driver`:
  ```powershell
  cargo install tauri-driver --locked
  ```
- `msedgedriver` нужной версии. npm-пакет ставится через `npm ci`, но его
  скачивание в CI отключено: пакет тянет бинарь с устаревшего CDN и может
  отставать от Edge. Поставьте драйвер под системный Edge:
  ```powershell
  $edgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
  $edge = (Get-Item $edgePath).VersionInfo.ProductVersion
  $env:EDGECHROMIUMDRIVER_CDNURL = 'https://msedgedriver.microsoft.com/'
  $env:EDGECHROMIUMDRIVER_VERSION = $edge
  node node_modules/msedgedriver/install.js
  ```
  Либо укажите путь к подходящему драйверу через `MSEDGEDRIVER_PATH`.
  Если `npm install`/`npm ci` пытается скачать драйвер и падает без сети,
  выполните установку с `EDGECHROMIUMDRIVER_SKIP_DOWNLOAD=true`.

## Запуск

```powershell
npm run test:e2e:desktop
```

Скрипт делает три шага:

1. проверяет Windows, `git`, `node:sqlite`, `tauri-driver`, `msedgedriver` и Edge;
2. собирает приложение `tauri build --debug --no-bundle` (frontend-сборка идёт
   через `beforeBuildCommand`, бандлинг и подпись не нужны);
3. запускает `wdio run wdio.desktop.conf.ts`.

Если чего-то не хватает, профиль **явно пропускается** с кодом 0 и сообщением,
какой компонент отсутствует и как его поставить. Это не маскирует причину и не
ломает `npm run test:e2e`. CI-job `desktop-e2e` ставит драйверы заранее, чтобы
пропуск там был исключением.

### Переменные окружения

| Переменная | Назначение |
| --- | --- |
| `REWIND_DESKTOP_APP` | путь к собранному exe (по умолчанию `src-tauri/target/debug/rewind.exe`) |
| `TAURI_DRIVER_PATH` | путь к `tauri-driver` (иначе `~/.cargo/bin` или `PATH`) |
| `MSEDGEDRIVER_PATH` / `EDGEWEBDRIVER` | путь к `msedgedriver.exe` |
| `REWIND_OPENCODE_DB`, `REWIND_OPENCODE_SNAPSHOT`, `REWIND_CODEX_HOME`, `REWIND_CODEX_ROOTS` | выставляются конфигом прогона на временный каталог; вручную задавать не нужно |

## Изоляция данных

На каждый прогон создаётся временный каталог, и приложение получает только его:

```
<tmp>/opencode/opencode.db      SQLite opencode (v1 и v2)
<tmp>/opencode/snapshot/<project>/<repo>  git-снапшоты
<tmp>/codex/state_5.sqlite      индекс Codex
<tmp>/codex/sessions/**/rollout-*.jsonl
<tmp>/claude/session-*.jsonl    транскрипт Claude Code
<tmp>/project, <tmp>/project-b  рабочие каталоги git
```

Пользовательские `~/.local/share/opencode`, `~/.codex` и `~/.claude` не читаются
и не изменяются. Каждый сценарий заново заполняет temp-каталог детерминированными
фикстурами; при падении каталог копируется в `e2e/desktop/.artifacts/workspace`
вместе с логом `tauri-driver.log` и скриншотом (если WebDriver его поддерживает).

## Сценарии

`e2e/desktop/*.wdio.ts` используют только существующие `data-testid` и реальные
команды, без моков `invoke`:

- `01-session-list` — пустое состояние и список opencode/Codex сессий;
- `02-open-session` — открытие opencode v2 и Codex, диалог и позиция шага;
- `03-file-reconstruction` — `after`-контент из snapshot-репозитория и Codex по `apply_patch`;
- `04-snapshot-unavailable` — `unavailable` и patch-fallback;
- `05-timeline-seek` — перемотка, play/pause, шаг вперёд/назад;
- `06-live-opencode` — дописывание строк SQLite и дочитывание без сброса позиции;
- `07-live-text` — append и перезапись rollout Codex; live-команды Claude Code;
- `08-location-switched` — дельты из snapshot-репозитория другого worktree.

### Ограничение: Claude Code по пути

Файл Claude Code открывается через нативный диалог Windows, который WebDriver не
умеет нажимать (это отдельное окно ОС, а не WebView). Поэтому в desktop-профиле
`load_text_session` проверяется реальным вызовом команды из webview, а не через
кнопку «Открыть файл…». Live-команды Claude Code проверяются так же —
`session_live_probe` и `session_live_read_tail` на реальном `.jsonl`. Те же
источники в UI покрыты сценариями Codex.
