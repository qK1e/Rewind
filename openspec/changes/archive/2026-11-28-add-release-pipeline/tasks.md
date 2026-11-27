# Tasks

## 1. Локальные скрипты и версия

- [x] 1.1 Поднять версию в `package.json` до `0.1.0` и добавить скрипты `check` (`typecheck` + `lint` + `test`) и `release:build` (`build` + `tauri build`). Проверка: `npm run check` зелёный.
- [x] 1.2 В `src-tauri/tauri.conf.json` заменить `bundle.targets: "all"` на `["nsis", "msi"]` и убедиться, что версия совпадает с `package.json`. Проверка: `npm run tauri build` создаёт MSI и NSIS в `src-tauri/target/release/bundle`.

## 2. CI

- [x] 2.1 Добавить `.github/workflows/ci.yml` для `push` и `pull_request`: `windows-latest`, `concurrency` с отменой, `setup-node` 22 с кэшем npm, `npm ci`, `typecheck`, `lint`, `test`, `build`, `test:e2e` без `playwright install`, `dtolnay/rust-toolchain`, `Swatinem/rust-cache` с `workspaces: src-tauri`, `cargo test --manifest-path src-tauri/Cargo.toml`. Проверка: workflow проходит на тестовой ветке в Actions, локально `npm run check` и `cargo test` зелёные.
- [x] 2.2 Добавить в CI шаг проверки согласованности версий (`package.json` и `src-tauri/tauri.conf.json`). Проверка: при искусственном расхождении версий шаг падает, после возврата — проходит.

## 3. Релиз

- [x] 3.1 Добавить `.github/workflows/release.yml` на теги `v*`: проверка, что тег, версия `package.json` и версия `tauri.conf.json` совпадают; сборка через `tauri-apps/tauri-action` с `releaseDraft: true` и `--target x86_64-pc-windows-msvc`; права `contents: write`. Проверка: тег на тестовой ветке создаёт черновой релиз с MSI и NSIS.
- [x] 3.2 Добавить в релизный workflow шаг подсчёта `SHA256SUMS.txt` для собранных бандлов и его прикладывание к релизу. Проверка: файл присутствует в черновом релизе, хэши совпадают с локальными.

## 4. Документация

- [x] 4.1 Обновить README: раздел про проверки (команды CI и локальный эквивалент), раздел «Сборка и релиз» (тег `vX.Y.Z`, черновой релиз, артефакты MSI/NSIS, контрольные суммы), обновить «Известные ограничения» (CI и установщики появились; подпись и автообновление остаются вне рамок). Проверка: команды из README выполняются как написано.

## Workflow follow-up

- Archive the change after review.
- Confirm that `openspec validate add-release-pipeline --strict` is green before archiving.
