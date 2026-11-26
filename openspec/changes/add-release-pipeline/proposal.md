# Proposal

## Why

Сейчас проверки запускаются только руками локально, а установщик собирается вручную и нигде не публикуется: в README прямо записано «Нет установщиков, автообновления и CI». Из-за этого регрессия в тестах или сборке обнаруживается человеком, а чтобы отдать приложение другому человеку, нужно иметь на машине полный Rust-тулчейн.

## What Changes

- Добавляется CI (`.github/workflows/ci.yml`): на push и pull request в `windows-latest` выполняются `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e` (Playwright на системном Edge) и `cargo test` с кэшем Rust-сборки. Прогоны отменяются при новом коммите в ту же ветку.
- Добавляется релизный workflow (`.github/workflows/release.yml`): на тег `v*` проверяется совпадение версии с `package.json`, собирается приложение через `tauri build` и публикуется черновой GitHub Release с установщиками MSI, NSIS и файлом контрольных сумм.
- Единый источник версии: `package.json`; `src-tauri/tauri.conf.json` синхронизируется с ним и проверяется в CI.
- `src-tauri/tauri.conf.json`: явные цели бандла `nsis` и `msi` вместо `all` (сборка только под Windows), версия `0.1.0` в обоих файлах.
- Добавляются npm-скрипты: `check` (typecheck + lint + unit) для локального повторения CI и `release:build` для локальной сборки установщиков.
- Обновляется README: разделы «Проверки» и «Сборка и релиз», снятие ограничения про отсутствие CI и установщиков.

Вне рамок: подпись кода и SmartScreen-репутация, автообновление (`tauri-plugin-updater`), сборки под macOS и Linux, desktop e2e через `tauri-driver`, публикация в Microsoft Store. Для них остаются прежние ограничения в README.

## Capabilities

### New Capabilities

Нет: изменение не меняет поведение приложения, это инфраструктура сборки и проверок (`.openspec.yaml` помечен `skip_specs: true`).

### Modified Capabilities

Нет.

## Impact

- Новые `.github/workflows/ci.yml` и `.github/workflows/release.yml`.
- `package.json` — версия `0.1.0`, скрипты `check` и `release:build`.
- `src-tauri/tauri.conf.json` — версия и цели бандла.
- `README.md` — проверки, сборка и релиз, обновление раздела «Известные ограничения».
- Секреты: релиз использует только встроенный `GITHUB_TOKEN`; внешние секреты не требуются.
- Новых runtime-зависимостей нет; в CI дополнительно используется `Swatinem/rust-cache` и `tauri-apps/tauri-action`.
- Файловое пересечение с другими изменениями: только `README.md` и `package.json` (скрипты). Код приложения, адаптеры, движок и компоненты не затрагиваются, поэтому работу можно вести параллельно с любыми изменениями по данным и рендерингу.
